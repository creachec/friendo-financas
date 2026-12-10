import type { DatabaseSync } from 'node:sqlite';
import type {
  AccountView,
  BudgetItemView,
  BudgetSuggestion,
  CreditCardSummary,
  DashboardData,
  InsightView,
  LoanView,
  OwnerScope,
  TxType,
  ViewScope,
} from '../../src/shared/types';
import {
  addDays,
  clampDayInMonth,
  currentMonthIso,
  money,
  monthRange,
  shiftMonth,
  todayIso,
} from '../../src/shared/format';
import { computeCardCycles } from './credit-cards';

interface FlowRow {
  type: TxType;
  amount_cents: number;
  owner: OwnerScope;
}

export interface PeriodFlow {
  incomeCents: number;
  expenseCents: number;
  withdrawalsCents: number;
  netCents: number;
}

export function computeFlowForRange(
  db: DatabaseSync,
  scope: ViewScope,
  startDate: string,
  endDate: string,
): PeriodFlow {
  const params: (string | number)[] = [startDate, endDate];
  const scopeSql = scope === 'all' ? '' : 'AND a.owner = ?';
  if (scope !== 'all') params.push(scope);

  const rows = db
    .prepare(
      `SELECT t.type, t.amount_cents, a.owner
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE t.date BETWEEN ? AND ?
         AND COALESCE(t.kind, '') != 'ajuste_inicial'
         ${scopeSql}`,
    )
    .all(...params) as unknown as FlowRow[];

  let incomeCents = 0;
  let expenseRawCents = 0;
  let withdrawalsCents = 0;

  for (const r of rows) {
    if (r.type === 'transferencia_interna' || r.type === 'pagamento_fatura') {
      continue;
    }
    if (r.type === 'despesa') {
      expenseRawCents += -r.amount_cents;
    } else if (r.type === 'estorno') {
      expenseRawCents += -r.amount_cents;
    } else if (r.type === 'receita') {
      incomeCents += r.amount_cents;
    } else if (r.type === 'retirada_prolabore') {
      if (scope === 'pj') {
        if (r.amount_cents < 0) {
          withdrawalsCents += Math.abs(r.amount_cents);
        }
      } else if (scope === 'pessoal') {
        if (r.amount_cents > 0) {
          incomeCents += r.amount_cents;
        }
      } else if (scope === 'all') {
        // Track PJ withdrawals for visibility in Visão Geral without distorting total income/expense/net!
        if (r.owner === 'pj' && r.amount_cents < 0) {
          withdrawalsCents += Math.abs(r.amount_cents);
        }
      }
    }
  }

  const expenseCents = Math.max(0, expenseRawCents);
  const netCents =
    scope === 'pj'
      ? incomeCents - expenseCents - withdrawalsCents
      : incomeCents - expenseCents;

  return { incomeCents, expenseCents, withdrawalsCents, netCents };
}

export function computeCashBalanceAsOf(
  db: DatabaseSync,
  scope: ViewScope,
  asOfDate: string,
): number {
  const params: (string | number)[] = [];
  const scopeSql = scope === 'all' ? '' : 'AND owner = ?';
  if (scope !== 'all') params.push(scope);

  const accounts = db
    .prepare(
      `SELECT id, opening_balance_cents, opening_date
       FROM accounts
       WHERE archived = 0
         AND kind != 'cartao_credito'
         AND restricted = 0
         ${scopeSql}`,
    )
    .all(...params) as unknown as Array<{
    id: number;
    opening_balance_cents: number;
    opening_date: string | null;
  }>;

  if (accounts.length === 0) return 0;

  let openingSum = 0;
  const ids: number[] = [];
  for (const acc of accounts) {
    ids.push(acc.id);
    if (!acc.opening_date || acc.opening_date <= asOfDate) {
      openingSum += Number(acc.opening_balance_cents) || 0;
    }
  }

  const placeholders = ids.map(() => '?').join(',');
  const txSumRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total
       FROM transactions
       WHERE account_id IN (${placeholders})
         AND date <= ?`,
    )
    .get(...ids, asOfDate) as { total: number } | undefined;

  return openingSum + (Number(txSumRow?.total) || 0);
}

export function computeBalanceSeries(
  db: DatabaseSync,
  scope: ViewScope,
  month: string,
  asOf = todayIso(),
): Array<{ date: string; cents: number }> {
  const { start, end, lastDay } = monthRange(month);
  const curMonth = asOf.slice(0, 7);
  if (month > curMonth) {
    return [];
  }
  const effectiveEnd = month === curMonth ? (asOf < end ? asOf : end) : end;
  const effectiveLastDay = Number(effectiveEnd.slice(8, 10));

  const params: (string | number)[] = [];
  const scopeSql = scope === 'all' ? '' : 'AND owner = ?';
  if (scope !== 'all') params.push(scope);

  const accounts = db
    .prepare(
      `SELECT id, opening_balance_cents, opening_date
       FROM accounts
       WHERE archived = 0
         AND kind != 'cartao_credito'
         AND restricted = 0
         ${scopeSql}`,
    )
    .all(...params) as unknown as Array<{
    id: number;
    opening_balance_cents: number;
    opening_date: string | null;
  }>;

  if (accounts.length === 0) return [];

  const ids = accounts.map((a) => a.id);
  const placeholders = ids.map(() => '?').join(',');
  const dayBeforeStart = addDays(start, -1);

  let running = 0;
  const openingsByDate = new Map<string, number>();
  for (const acc of accounts) {
    const ob = Number(acc.opening_balance_cents) || 0;
    if (!acc.opening_date || acc.opening_date <= dayBeforeStart) {
      running += ob;
    } else if (acc.opening_date >= start && acc.opening_date <= effectiveEnd) {
      openingsByDate.set(acc.opening_date, (openingsByDate.get(acc.opening_date) ?? 0) + ob);
    }
  }

  const priorRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total
       FROM transactions
       WHERE account_id IN (${placeholders})
         AND date < ?`,
    )
    .get(...ids, start) as { total: number } | undefined;
  running += Number(priorRow?.total) || 0;

  const dailyRows = db
    .prepare(
      `SELECT date, COALESCE(SUM(amount_cents), 0) AS delta
       FROM transactions
       WHERE account_id IN (${placeholders})
         AND date BETWEEN ? AND ?
       GROUP BY date`,
    )
    .all(...ids, start, effectiveEnd) as unknown as Array<{ date: string; delta: number }>;

  const deltaByDate = new Map<string, number>();
  for (const r of dailyRows) {
    deltaByDate.set(r.date, Number(r.delta) || 0);
  }

  const series: Array<{ date: string; cents: number }> = [];
  const limitDay = Math.min(lastDay, effectiveLastDay);
  for (let d = 1; d <= limitDay; d++) {
    const iso = `${month}-${String(d).padStart(2, '0')}`;
    running += (openingsByDate.get(iso) ?? 0) + (deltaByDate.get(iso) ?? 0);
    series.push({ date: iso, cents: running });
  }
  return series;
}

export function computeSpendingPace(
  db: DatabaseSync,
  scope: ViewScope,
  month: string,
  asOf = todayIso(),
): DashboardData['spendingPace'] {
  const { start, end, lastDay } = monthRange(month);
  const prevMonth = shiftMonth(month, -1);
  const prevRange = monthRange(prevMonth);
  const curMonth = asOf.slice(0, 7);

  let today = lastDay;
  if (month === curMonth) {
    today = Math.min(lastDay, Number(asOf.slice(8, 10)));
  } else if (month > curMonth) {
    today = 0;
  }

  const queryDailyExpenses = (s: string, e: string): Map<number, number> => {
    const params: (string | number)[] = [s, e];
    const scopeSql = scope === 'all' ? '' : 'AND a.owner = ?';
    if (scope !== 'all') params.push(scope);

    const rows = db
      .prepare(
        `SELECT t.date, t.type, t.amount_cents
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE t.date BETWEEN ? AND ?
           AND t.type IN ('despesa', 'estorno')
           AND COALESCE(t.kind, '') != 'ajuste_inicial'
           ${scopeSql}`,
      )
      .all(...params) as unknown as Array<{ date: string; type: TxType; amount_cents: number }>;

    const byDay = new Map<number, number>();
    for (const r of rows) {
      const day = Number(r.date.slice(8, 10));
      byDay.set(day, (byDay.get(day) ?? 0) + -r.amount_cents);
    }
    return byDay;
  };

  const curDaily = queryDailyExpenses(start, end);
  const prevDaily = queryDailyExpenses(prevRange.start, prevRange.end);

  const points: Array<{ day: number; currentCents: number | null; previousCents: number | null }> = [];
  let cumCur = 0;
  let cumPrev = 0;
  let prevAtSameDayCents = 0;

  for (let d = 1; d <= lastDay; d++) {
    if (d <= prevRange.lastDay) {
      cumPrev += prevDaily.get(d) ?? 0;
    }
    if (d <= today) {
      cumCur += curDaily.get(d) ?? 0;
    }
    if (d === Math.min(today, lastDay)) {
      prevAtSameDayCents = Math.max(0, cumPrev);
    }
    points.push({
      day: d,
      currentCents: d <= today ? Math.max(0, cumCur) : null,
      previousCents: Math.max(0, cumPrev),
    });
  }

  // If prevMonth has more days than current month (e.g. Jan 31 vs Feb 28), include remaining days in previousTotalCents
  let prevTotalRaw = cumPrev;
  for (let d = lastDay + 1; d <= prevRange.lastDay; d++) {
    prevTotalRaw += prevDaily.get(d) ?? 0;
  }

  return {
    today,
    lastDay,
    spentCents: Math.max(0, cumCur),
    previousAtSameDayCents: today > 0 ? prevAtSameDayCents : 0,
    previousTotalCents: Math.max(0, prevTotalRaw),
    previousMonth: prevMonth,
    points,
  };
}

export function computeMonthlyTrend(
  db: DatabaseSync,
  scope: ViewScope,
  month: string,
  asOf = todayIso(),
): DashboardData['monthlyTrend'] {
  const curMonth = asOf.slice(0, 7);
  const items: DashboardData['monthlyTrend'] = [];

  for (let delta = -5; delta <= 0; delta++) {
    const m = shiftMonth(month, delta);
    const range = monthRange(m);
    const flow = computeFlowForRange(db, scope, range.start, range.end);
    const partial = m === curMonth;
    const closingCents =
      m > curMonth
        ? null
        : computeCashBalanceAsOf(db, scope, partial ? (asOf < range.end ? asOf : range.end) : range.end);

    items.push({
      month: m,
      partial,
      incomeCents: flow.incomeCents,
      expenseCents: flow.expenseCents,
      withdrawalsCents: flow.withdrawalsCents,
      closingCents,
    });
  }

  return items;
}

export function computeCategoriesComparison(
  db: DatabaseSync,
  scope: ViewScope,
  month: string,
  asOf = todayIso(),
): DashboardData['categoriesComparison'] {
  const range = monthRange(month);
  const prevMonth = shiftMonth(month, -1);
  const prevRange = monthRange(prevMonth);
  const curMonth = asOf.slice(0, 7);
  const partial = month === curMonth;

  const currentEnd = partial ? (asOf < range.end ? asOf : range.end) : range.end;
  const dayNum = Number(currentEnd.slice(8, 10));
  const [py, pm] = prevMonth.split('-').map(Number);
  const previousThrough = partial ? clampDayInMonth(py, pm, dayNum) : prevRange.end;

  const queryByCategory = (startDate: string, endDate: string) => {
    const params: (string | number)[] = [startDate, endDate];
    const scopeSql = scope === 'all' ? '' : 'AND a.owner = ?';
    if (scope !== 'all') params.push(scope);

    const rows = db
      .prepare(
        `SELECT COALESCE(c.slug, 'outros') AS slug,
                COALESCE(c.name, 'Outros') AS name,
                t.amount_cents
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.date BETWEEN ? AND ?
           AND t.type IN ('despesa', 'estorno')
           AND COALESCE(t.kind, '') != 'ajuste_inicial'
           ${scopeSql}`,
      )
      .all(...params) as unknown as Array<{ slug: string; name: string; amount_cents: number }>;

    const map = new Map<string, { slug: string; name: string; rawCents: number; count: number }>();
    for (const r of rows) {
      const cur = map.get(r.slug) ?? { slug: r.slug, name: r.name, rawCents: 0, count: 0 };
      cur.rawCents += -r.amount_cents;
      cur.count += 1;
      map.set(r.slug, cur);
    }
    return map;
  };

  const curMap = queryByCategory(range.start, currentEnd);
  const prevMap = queryByCategory(prevRange.start, previousThrough);

  const allSlugs = new Set<string>([...curMap.keys(), ...prevMap.keys()]);
  const items: DashboardData['categoriesComparison']['items'] = [];

  for (const slug of allSlugs) {
    const cur = curMap.get(slug);
    const prev = prevMap.get(slug);
    const spentCents = Math.max(0, cur?.rawCents ?? 0);
    const previousCents = Math.max(0, prev?.rawCents ?? 0);
    if (spentCents === 0 && previousCents === 0) continue;
    items.push({
      slug,
      name: cur?.name ?? prev?.name ?? 'Outros',
      spentCents,
      previousCents,
      count: cur?.count ?? 0,
    });
  }

  items.sort((a, b) => b.spentCents - a.spentCents || b.previousCents - a.previousCents);

  return {
    previousMonth: prevMonth,
    partial,
    previousThrough,
    items,
  };
}

export function computeBudgets(
  db: DatabaseSync,
  scope: ViewScope,
  month: string,
): DashboardData['budgets'] {
  const range = monthRange(month);
  const ownerParams: string[] = scope === 'all' ? ['pessoal', 'pj'] : [scope];
  const ownerPlaceholders = ownerParams.map(() => '?').join(',');

  // Load budgets for exact month AND 'default' template
  const rows = db
    .prepare(
      `SELECT b.id, b.owner, b.month, b.category_id, b.limit_cents,
              c.slug AS category_slug, c.name AS category_name
       FROM budgets b
       JOIN categories c ON c.id = b.category_id
       WHERE b.owner IN (${ownerPlaceholders})
         AND b.month IN (?, 'default')
       ORDER BY CASE WHEN b.month = ? THEN 0 ELSE 1 END, c.sort ASC, c.name ASC`,
    )
    .all(...ownerParams, month, month) as unknown as Array<{
    id: number;
    owner: OwnerScope;
    month: string;
    category_id: number;
    limit_cents: number;
    category_slug: string;
    category_name: string;
  }>;

  // Deduplicate by (owner, category_id), preferring exact month override over 'default'
  const effective = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const key = `${r.owner}:${r.category_id}`;
    if (!effective.has(key)) {
      effective.set(key, r);
    }
  }

  // Compute spent in month per (owner, category_id)
  const spentRows = db
    .prepare(
      `SELECT a.owner, t.category_id, COALESCE(SUM(-t.amount_cents), 0) AS raw_spent
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE t.date BETWEEN ? AND ?
         AND t.type IN ('despesa', 'estorno')
         AND COALESCE(t.kind, '') != 'ajuste_inicial'
         AND t.category_id IS NOT NULL
         AND a.owner IN (${ownerPlaceholders})
       GROUP BY a.owner, t.category_id`,
    )
    .all(range.start, range.end, ...ownerParams) as unknown as Array<{
    owner: OwnerScope;
    category_id: number;
    raw_spent: number;
  }>;

  const spentMap = new Map<string, number>();
  for (const r of spentRows) {
    spentMap.set(`${r.owner}:${r.category_id}`, Math.max(0, Number(r.raw_spent) || 0));
  }

  const items: BudgetItemView[] = [];
  let totalLimitCents = 0;
  let totalSpentCents = 0;
  const budgetedCatIds = new Set<number>();

  for (const b of effective.values()) {
    const spentCents = spentMap.get(`${b.owner}:${b.category_id}`) ?? 0;
    const limitCents = Math.max(0, Number(b.limit_cents) || 0);
    const remainingCents = limitCents - spentCents;
    const pct = limitCents > 0 ? Math.round((spentCents / limitCents) * 100) : 0;
    const alert: null | 'atencao' | 'estourado' =
      spentCents > limitCents ? 'estourado' : pct >= 80 ? 'atencao' : null;

    totalLimitCents += limitCents;
    totalSpentCents += spentCents;
    budgetedCatIds.add(b.category_id);

    items.push({
      id: b.id,
      owner: b.owner,
      month,
      category: { id: b.category_id, slug: b.category_slug, name: b.category_name },
      limitCents,
      spentCents,
      remainingCents,
      pct,
      alert,
    });
  }

  items.sort((a, b) => b.pct - a.pct || b.spentCents - a.spentCents);

  // Suggestions based on 3-month average of unbudgeted expense categories
  const start3m = monthRange(shiftMonth(month, -2)).start;
  const avgRows = db
    .prepare(
      `SELECT c.id, c.slug, c.name, COALESCE(SUM(-t.amount_cents), 0) AS raw_total
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN categories c ON c.id = t.category_id
       WHERE t.date BETWEEN ? AND ?
         AND t.type IN ('despesa', 'estorno')
         AND COALESCE(t.kind, '') != 'ajuste_inicial'
         AND c.kind = 'despesa'
         AND a.owner IN (${ownerPlaceholders})
       GROUP BY c.id
       ORDER BY raw_total DESC
       LIMIT 10`,
    )
    .all(start3m, range.end, ...ownerParams) as unknown as Array<{
    id: number;
    slug: string;
    name: string;
    raw_total: number;
  }>;

  const suggestions: BudgetSuggestion[] = [];
  for (const r of avgRows) {
    if (budgetedCatIds.has(r.id)) continue;
    const total = Math.max(0, Number(r.raw_total) || 0);
    if (total <= 0) continue;
    const averageCents = Math.round(total / 3);
    if (averageCents < 5000) continue;
    const suggestedCents = Math.ceil(averageCents / 5000) * 5000;
    suggestions.push({
      category: { id: r.id, slug: r.slug, name: r.name },
      averageCents,
      suggestedCents,
    });
    if (suggestions.length >= 5) break;
  }

  return { items, totalLimitCents, totalSpentCents, suggestions };
}

export function computeMonthPlan(
  db: DatabaseSync,
  params: {
    scope: ViewScope;
    month: string;
    asOf: string;
    cashBalanceCents: number;
    monthIncomeCents: number;
    monthExpenseCents: number;
    bills: DashboardData['bills'];
    budgets: DashboardData['budgets'];
    loans: LoanView[];
    creditCards: CreditCardSummary[];
  },
): DashboardData['monthPlan'] {
  const {
    scope,
    month,
    asOf,
    cashBalanceCents,
    monthIncomeCents,
    monthExpenseCents,
    bills,
    budgets,
    loans,
    creditCards,
  } = params;

  const curMonth = asOf.slice(0, 7);
  const range = monthRange(month);

  // Estimate planned income using trailing 3-month average if current/future month
  let incomePlannedCents = monthIncomeCents;
  if (month >= curMonth) {
    let pastIncomeSum = 0;
    let countedMonths = 0;
    for (let d = -3; d <= -1; d++) {
      const m = shiftMonth(month, d);
      const r = monthRange(m);
      const fl = computeFlowForRange(db, scope, r.start, r.end);
      if (fl.incomeCents > 0) {
        pastIncomeSum += fl.incomeCents;
        countedMonths++;
      }
    }
    if (countedMonths > 0) {
      const avgIncome = Math.round(pastIncomeSum / countedMonths);
      incomePlannedCents = Math.max(monthIncomeCents, avgIncome);
    }
  }

  // Credit card invoices due in `month` (and unpaid closed/current due <= month for projection)
  let cardInvoicesDueCents = 0;
  let pendingInvoicesCents = 0;

  for (const card of creditCards) {
    const { cycles } = computeCardCycles(
      db,
      { id: card.accountId, closing_day: card.closingDay, due_day: card.dueDay },
      asOf,
    );
    for (const cycle of cycles.values()) {
      if (cycle.month === month) {
        cardInvoicesDueCents += cycle.totalCents;
      }
      if (cycle.month <= month && cycle.remainingCents > 0) {
        pendingInvoicesCents += cycle.remainingCents;
      }
    }
  }

  // Unsettled loans with a payment due in `month`
  let loansDueCents = 0;
  for (const loan of loans) {
    if (loan.settled || loan.paidMonths >= loan.months) continue;
    const firstMonth = loan.firstDueDate.slice(0, 7);
    const lastMonth = shiftMonth(firstMonth, Math.max(0, loan.months - 1));
    if (month >= firstMonth && month <= lastMonth) {
      loansDueCents += Math.min(loan.monthlyCents, loan.remainingCents);
    }
  }

  const budgetsPlannedCents = budgets.totalLimitCents;
  const budgetsSpentCents = budgets.totalSpentCents;
  const budgetsLeftCents = budgets.items.reduce(
    (sum, item) => sum + Math.max(0, item.limitCents - item.spentCents),
    0,
  );
  const unplannedCents = Math.max(0, monthExpenseCents - budgetsSpentCents - bills.paidCents);

  let projection: DashboardData['monthPlan']['projection'] = null;
  if (month >= curMonth) {
    const expectedIncomeCents = Math.max(0, incomePlannedCents - monthIncomeCents);
    const pendingBillsCents = bills.pendingCents;
    const pendingLoansCents = loansDueCents;
    const endCents =
      cashBalanceCents +
      expectedIncomeCents -
      pendingBillsCents -
      pendingInvoicesCents -
      pendingLoansCents -
      budgetsLeftCents;

    projection = {
      balanceCents: cashBalanceCents,
      expectedIncomeCents,
      pendingBillsCents,
      pendingInvoicesCents,
      pendingLoansCents,
      budgetLeftCents: budgetsLeftCents,
      endCents,
      endDate: range.end,
    };
  }

  return {
    incomePlannedCents,
    incomeDoneCents: monthIncomeCents,
    billsPlannedCents: bills.totalCents,
    billsDoneCents: bills.paidCents,
    billsLeftCents: bills.pendingCents,
    cardInvoicesDueCents,
    loansDueCents,
    budgetsPlannedCents,
    budgetsSpentCents,
    budgetsLeftCents,
    unplannedCents,
    projection,
  };
}

export function computeStatementMismatches(
  db: DatabaseSync,
  accounts: AccountView[],
): DashboardData['mismatches'] {
  const mismatches: DashboardData['mismatches'] = [];

  for (const acc of accounts) {
    if (acc.kind === 'cartao_credito' || acc.archived) continue;
    const latest = db
      .prepare(
        `SELECT date, balance_cents
         FROM statement_balances
         WHERE account_id = ?
         ORDER BY date DESC
         LIMIT 1`,
      )
      .get(acc.id) as { date: string; balance_cents: number } | undefined;

    if (!latest) continue;

    const txRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total
         FROM transactions
         WHERE account_id = ? AND date <= ?`,
      )
      .get(acc.id, latest.date) as { total: number } | undefined;

    const opening = !acc.openingDate || acc.openingDate <= latest.date ? acc.openingBalanceCents : 0;
    const computedCents = opening + (Number(txRow?.total) || 0);
    const expectedCents = Number(latest.balance_cents) || 0;
    const diffCents = computedCents - expectedCents;

    if (diffCents !== 0) {
      mismatches.push({
        accountSlug: acc.slug,
        accountName: acc.name,
        date: latest.date,
        expectedCents,
        computedCents,
        diffCents,
      });
    }
  }

  return mismatches;
}

export function refreshAndListInsights(
  db: DatabaseSync,
  params: {
    scope: ViewScope;
    month: string;
    creditCards: CreditCardSummary[];
    bills: DashboardData['bills'];
    budgets: DashboardData['budgets'];
    spendingPace: DashboardData['spendingPace'];
    businessOverview: DashboardData['businessOverview'];
    reviewCount: number;
  },
): InsightView[] {
  const {
    scope,
    month,
    creditCards,
    bills,
    budgets,
    spendingPace,
    businessOverview,
    reviewCount,
  } = params;

  const candidates: Array<{
    key: string;
    scope: ViewScope;
    kind: string;
    title: string;
    text: string;
    tone: 'info' | 'warning' | 'good';
  }> = [];

  // 1. Closed unpaid credit card invoices
  for (const card of creditCards) {
    for (const inv of card.closedUnpaidInvoices) {
      candidates.push({
        key: `card-closed:${card.accountId}:${inv.month}`,
        scope: card.owner,
        kind: 'fatura_fechada',
        title: `Fatura fechada em aberto — ${card.name}`,
        text: `A fatura ${inv.month} do cartão ${card.name} tem saldo pendente de ${money(inv.remainingCents)} (vencimento ${inv.dueDate.slice(8, 10)}/${inv.dueDate.slice(5, 7)}).`,
        tone: 'warning',
      });
    }
    if (card.limitTotalCents > 0 && card.usagePct >= 80) {
      candidates.push({
        key: `card-limit:${card.accountId}:${month}`,
        scope: card.owner,
        kind: 'limite_cartao',
        title: `Limite alto no ${card.name} (${card.usagePct}%)`,
        text: `Você já comprometeu ${money(card.limitUsedCents)} de ${money(card.limitTotalCents)}. Restam ${money(card.limitAvailableCents)} disponíveis.`,
        tone: 'warning',
      });
    }
  }

  // 2. Overdue bills
  const overdueBills = bills.pending.filter((b) => b.status === 'atrasado');
  if (overdueBills.length > 0) {
    const overdueSum = overdueBills.reduce((s, b) => s + (b.amountCents ?? 0), 0);
    candidates.push({
      key: `bills-overdue:${scope}:${month}`,
      scope,
      kind: 'contas_atrasadas',
      title: `${overdueBills.length} conta(s) fixa(s) vencida(s)`,
      text: `Há ${overdueBills.length} conta(s) pendente(s) após o vencimento${overdueSum > 0 ? `, somando ${money(overdueSum)}` : ''}.`,
      tone: 'warning',
    });
  }

  // 3. Exceeded budgets
  for (const b of budgets.items) {
    if (b.alert === 'estourado') {
      candidates.push({
        key: `budget-over:${b.owner}:${b.category.slug}:${month}`,
        scope: b.owner,
        kind: 'orcamento_estourado',
        title: `Orçamento de ${b.category.name} ultrapassado`,
        text: `Gasto de ${money(b.spentCents)} para um limite de ${money(b.limitCents)} (${b.pct}%).`,
        tone: 'warning',
      });
    }
  }

  // 4. Spending pace spike vs previous month
  if (
    month === currentMonthIso() &&
    spendingPace.today >= 5 &&
    spendingPace.previousAtSameDayCents > 20000 &&
    spendingPace.spentCents > spendingPace.previousAtSameDayCents * 1.2
  ) {
    const diffPct = Math.round(
      ((spendingPace.spentCents - spendingPace.previousAtSameDayCents) /
        spendingPace.previousAtSameDayCents) *
        100,
    );
    candidates.push({
      key: `pace-high:${scope}:${month}`,
      scope,
      kind: 'ritmo_gastos',
      title: `Ritmo de gastos ${diffPct}% acima do mês anterior`,
      text: `Até o dia ${spendingPace.today}, os gastos somam ${money(spendingPace.spentCents)}, contra ${money(spendingPace.previousAtSameDayCents)} no mesmo ponto de ${spendingPace.previousMonth}.`,
      tone: 'warning',
    });
  }

  // 5. Business operating profit summary
  if (scope === 'pj' && businessOverview.revenueMonthCents > 0) {
    if (businessOverview.operatingProfitCents > 0) {
      const margin = Math.round(
        (businessOverview.operatingProfitCents / businessOverview.revenueMonthCents) * 100,
      );
      candidates.push({
        key: `pj-profit:${month}`,
        scope: 'pj',
        kind: 'lucro_pj',
        title: `Lucro operacional de ${money(businessOverview.operatingProfitCents)} (${margin}%)`,
        text: `Faturamento de ${money(businessOverview.revenueMonthCents)} com despesas operacionais de ${money(businessOverview.expensesMonthCents)}${businessOverview.withdrawalsMonthCents > 0 ? ` e retiradas de ${money(businessOverview.withdrawalsMonthCents)}` : ''}.`,
        tone: 'good',
      });
    }
  }

  // 6. Review queue reminder
  if (reviewCount >= 3) {
    candidates.push({
      key: `review-queue:${scope}:${month}`,
      scope,
      kind: 'revisao_pendente',
      title: `${reviewCount} lançamentos aguardando revisão`,
      text: `Confirme as categorias na fila de revisão para manter os relatórios e orçamentos precisos.`,
      tone: 'info',
    });
  }

  // Upsert generated insights (preserving status if user already accepted/ignored)
  const upsert = db.prepare(`
    INSERT INTO insights (key, scope, kind, title, text, tone, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'novo', datetime('now'), datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      title = excluded.title,
      text = excluded.text,
      tone = excluded.tone,
      updated_at = datetime('now')
  `);

  const activeKeys = new Set<string>();
  for (const c of candidates) {
    activeKeys.add(c.key);
    upsert.run(c.key, c.scope, c.kind, c.title, c.text, c.tone);
  }

  if (activeKeys.size === 0) return [];

  const placeholders = Array.from(activeKeys)
    .map(() => '?')
    .join(',');
  const rows = db
    .prepare(
      `SELECT id, key, scope, kind, title, text, tone, status, created_at
       FROM insights
       WHERE key IN (${placeholders}) AND status != 'ignorado'
       ORDER BY CASE tone WHEN 'warning' THEN 0 WHEN 'info' THEN 1 ELSE 2 END, id ASC`,
    )
    .all(...Array.from(activeKeys)) as unknown as Array<{
    id: number;
    key: string;
    scope: ViewScope;
    kind: string;
    title: string;
    text: string;
    tone: 'info' | 'warning' | 'good';
    status: 'novo' | 'aceito' | 'ignorado';
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    scope: r.scope,
    kind: r.kind,
    title: r.title,
    text: r.text,
    tone: r.tone,
    status: r.status,
    createdAt: r.created_at,
  }));
}

import type { DatabaseSync } from 'node:sqlite';
import type {
  AccountKind,
  OwnerScope,
  PurchaseSimulationInput,
  PurchaseSimulationResult,
} from '../../src/shared/types';
import {
  addDays,
  clampDayInMonth,
  computeInvoiceMonth,
  dayMonth,
  invoiceCycleDates,
  money,
  shiftMonth,
  splitInstallments,
  todayIso,
} from '../../src/shared/format';
import { computeCardCycles, getCreditCardSummaryById } from './credit-cards';
import { computeCashBalanceAsOf } from './analytics';

interface AccountRow {
  id: number;
  name: string;
  kind: AccountKind;
  owner: OwnerScope;
  opening_balance_cents: number;
}

export function runPurchaseSimulationQuery(
  db: DatabaseSync,
  input: PurchaseSimulationInput,
  asOf = todayIso(),
): PurchaseSimulationResult {
  const account = db
    .prepare(`SELECT id, name, kind, owner, opening_balance_cents FROM accounts WHERE id = ?`)
    .get(input.accountId) as AccountRow | undefined;

  if (!account) {
    throw new Error(`Conta não encontrada para simulação (id=${input.accountId}).`);
  }

  const amountCents = Math.abs(Math.round(Number(input.amountCents) || 0));
  if (amountCents <= 0) {
    throw new Error('Informe um valor maior que zero para simular a compra.');
  }

  const purchaseDate =
    input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : asOf;
  const warnings: string[] = [];
  const assumptions: string[] = [];

  if (input.mode === 'credit') {
    if (account.kind !== 'cartao_credito') {
      throw new Error('Para simulação no cartão, selecione uma conta do tipo cartão de crédito.');
    }
    const card = getCreditCardSummaryById(db, account.id, asOf);
    if (!card) {
      throw new Error('Dados do cartão de crédito não encontrados.');
    }

    const installmentsCount = Math.max(
      1,
      Math.min(48, Math.trunc(Number(input.installmentsCount ?? 1) || 1)),
    );
    const parts = splitInstallments(amountCents, installmentsCount);
    const installmentCents = parts[0];

    const limitTotalCents = card.limitTotalCents;
    const limitAvailableBeforeCents = card.limitAvailableCents;
    const limitAvailableAfterCents = limitAvailableBeforeCents - amountCents;
    const fitsLimit = limitAvailableAfterCents >= 0;

    const firstInvoiceMonth = computeInvoiceMonth(purchaseDate, card.closingDay, card.dueDay);
    const { cycles } = computeCardCycles(
      db,
      { id: card.accountId, closing_day: card.closingDay, due_day: card.dueDay },
      asOf,
    );

    const affectedInvoices: NonNullable<PurchaseSimulationResult['creditCheck']>['affectedInvoices'] = [];
    let peakInvoiceCents = 0;
    let peakInvoiceMonth = firstInvoiceMonth;

    for (let i = 0; i < installmentsCount; i++) {
      const m = shiftMonth(firstInvoiceMonth, i);
      const { dueDate } = invoiceCycleDates(m, card.closingDay, card.dueDay);
      const beforeCents = cycles.get(m)?.remainingCents ?? 0;
      const addedCents = parts[i];
      const afterCents = beforeCents + addedCents;
      if (afterCents > peakInvoiceCents) {
        peakInvoiceCents = afterCents;
        peakInvoiceMonth = m;
      }
      affectedInvoices.push({
        month: m,
        dueDate,
        beforeCents,
        addedCents,
        afterCents,
      });
    }

    if (!fitsLimit) {
      warnings.push(
        `A compra excede o limite disponível do cartão em ${money(Math.abs(limitAvailableAfterCents))}.`,
      );
    } else if (limitTotalCents > 0) {
      const newUsagePct = Math.round(((card.limitUsedCents + amountCents) / limitTotalCents) * 100);
      if (newUsagePct >= 85) {
        warnings.push(
          `O comprometimento do cartão subiria para ${newUsagePct}% do limite total (${money(limitTotalCents)}).`,
        );
      }
    }

    const scopeCashCents = computeCashBalanceAsOf(db, input.scope, asOf);
    if (peakInvoiceCents > scopeCashCents && scopeCashCents >= 0) {
      warnings.push(
        `A fatura de ${peakInvoiceMonth} chegaria a ${money(peakInvoiceCents)}, acima do caixa atual de ${money(scopeCashCents)}.`,
      );
    }

    const cardLabel = /^cart[aã]o\b/i.test(card.name) ? card.name : `Cartão ${card.name}`;
    assumptions.push(
      `${cardLabel}: fechamento dia ${card.closingDay}, vencimento dia ${card.dueDay} (melhor dia de compra: ${card.bestPurchaseDay}).`,
    );
    assumptions.push(
      installmentsCount === 1
        ? `Compra à vista no crédito entrando na fatura ${firstInvoiceMonth}.`
        : `Parcelamento em ${installmentsCount}x de ${money(installmentCents)} sem juros a partir da fatura ${firstInvoiceMonth}.`,
    );
    assumptions.push(
      `O valor total (${money(amountCents)}) consome o limite disponível imediatamente e libera conforme cada fatura for paga.`,
    );

    return {
      mode: 'credit',
      amountCents,
      installmentsCount,
      installmentCents,
      accountName: card.name,
      canAfford: fitsLimit,
      creditCheck: {
        limitTotalCents,
        limitAvailableBeforeCents,
        limitAvailableAfterCents,
        fitsLimit,
        affectedInvoices,
      },
      warnings,
      assumptions,
    };
  }

  // Cash mode (30-day projection)
  if (account.kind === 'cartao_credito') {
    throw new Error('Para simulação à vista, selecione uma conta bancária, carteira ou dinheiro.');
  }

  const txSumRow = db
    .prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS total FROM transactions WHERE account_id = ?`)
    .get(account.id) as { total: number } | undefined;
  const currentBalanceCents = (Number(account.opening_balance_cents) || 0) + (Number(txSumRow?.total) || 0);

  const start = purchaseDate < asOf ? purchaseDate : asOf;
  const end = addDays(purchaseDate > asOf ? purchaseDate : asOf, 30);
  const delayDays = Math.max(0, Math.trunc(Number(input.delayIncomeDays ?? 0) || 0));

  const scheduledDeltaByDate = new Map<string, number>();
  const addScheduled = (isoDate: string, deltaCents: number) => {
    if (isoDate < start || isoDate > end || deltaCents === 0) return;
    scheduledDeltaByDate.set(isoDate, (scheduledDeltaByDate.get(isoDate) ?? 0) + deltaCents);
  };

  // Collect all YYYY-MM months touched by [start, end]
  const monthsInWindow: string[] = [];
  let cursorMonth = start.slice(0, 7);
  const endMonth = end.slice(0, 7);
  while (cursorMonth <= endMonth) {
    monthsInWindow.push(cursorMonth);
    cursorMonth = shiftMonth(cursorMonth, 1);
  }

  // 1. Scheduled unpaid active bills
  const bills = db
    .prepare(
      `SELECT id, name, amount_cents, due_day
       FROM bills
       WHERE owner = ? AND active = 1
         AND amount_cents IS NOT NULL AND amount_cents > 0
         AND due_day IS NOT NULL
         AND (account_id IS NULL OR account_id = ?)`,
    )
    .all(input.scope, account.id) as unknown as Array<{
    id: number;
    name: string;
    amount_cents: number;
    due_day: number;
  }>;

  let billsConsidered = 0;
  let billsSumCents = 0;
  for (const bill of bills) {
    for (const m of monthsInWindow) {
      const paid = db
        .prepare(`SELECT status FROM bill_occurrences WHERE bill_id = ? AND month = ?`)
        .get(bill.id, m) as { status: string } | undefined;
      if (paid?.status === 'pago') continue;

      const [y, mo] = m.split('-').map(Number);
      const dueDate = clampDayInMonth(y, mo, bill.due_day);
      if (dueDate >= start && dueDate <= end) {
        addScheduled(dueDate, -Math.abs(bill.amount_cents));
        billsConsidered++;
        billsSumCents += Math.abs(bill.amount_cents);
      }
    }
  }

  // 2. Scheduled pending credit card invoices paid by this account (or same owner with no payment_account_id)
  const cardRows = db
    .prepare(
      `SELECT id, name, closing_day, due_day
       FROM accounts
       WHERE kind = 'cartao_credito' AND archived = 0
         AND (payment_account_id = ? OR (payment_account_id IS NULL AND owner = ?))`,
    )
    .all(account.id, input.scope) as unknown as Array<{
    id: number;
    name: string;
    closing_day: number | null;
    due_day: number | null;
  }>;

  let invoicesConsidered = 0;
  let invoicesSumCents = 0;
  for (const card of cardRows) {
    const { cycles } = computeCardCycles(db, card, asOf);
    for (const cycle of cycles.values()) {
      if (cycle.remainingCents <= 0) continue;
      if (cycle.dueDate >= start && cycle.dueDate <= end) {
        addScheduled(cycle.dueDate, -cycle.remainingCents);
        invoicesConsidered++;
        invoicesSumCents += cycle.remainingCents;
      }
    }
  }

  // 3. Scheduled unsettled loans
  const loans = db
    .prepare(
      `SELECT id, name, monthly_cents, months, paid_months, first_due_date
       FROM loans
       WHERE owner = ? AND settled = 0 AND paid_months < months`,
    )
    .all(input.scope) as unknown as Array<{
    id: number;
    name: string;
    monthly_cents: number;
    months: number;
    paid_months: number;
    first_due_date: string;
  }>;

  let loansSumCents = 0;
  for (const loan of loans) {
    const firstMonth = loan.first_due_date.slice(0, 7);
    const lastMonth = shiftMonth(firstMonth, Math.max(0, loan.months - 1));
    const dueDay = Number(loan.first_due_date.slice(8, 10)) || 10;
    for (const m of monthsInWindow) {
      if (m < firstMonth || m > lastMonth) continue;
      const [y, mo] = m.split('-').map(Number);
      const dueDate = clampDayInMonth(y, mo, dueDay);
      if (dueDate >= start && dueDate <= end) {
        addScheduled(dueDate, -Math.abs(loan.monthly_cents));
        loansSumCents += Math.abs(loan.monthly_cents);
      }
    }
  }

  // 4. Expected recurring income from prior 35 days (shifted +1 month + delayDays)
  const lookbackStart = addDays(start, -35);
  const lookbackEnd = addDays(start, -1);
  const priorIncomes = db
    .prepare(
      `SELECT date, amount_cents, type
       FROM transactions
       WHERE account_id = ?
         AND date BETWEEN ? AND ?
         AND amount_cents > 0
         AND (type = 'receita' OR (? = 'pessoal' AND type = 'retirada_prolabore'))`,
    )
    .all(account.id, lookbackStart, lookbackEnd, input.scope) as unknown as Array<{
    date: string;
    amount_cents: number;
    type: string;
  }>;

  let expectedIncomeSumCents = 0;
  for (const inc of priorIncomes) {
    const nextMonth = shiftMonth(inc.date.slice(0, 7), 1);
    const [ny, nm] = nextMonth.split('-').map(Number);
    const baseProjected = clampDayInMonth(ny, nm, Number(inc.date.slice(8, 10)) || 1);
    const projectedDate = delayDays > 0 ? addDays(baseProjected, delayDays) : baseProjected;
    if (projectedDate > start && projectedDate <= end) {
      addScheduled(projectedDate, inc.amount_cents);
      expectedIncomeSumCents += inc.amount_cents;
    }
  }

  // Build daily series
  const series: Array<{ date: string; withoutCents: number; withCents: number }> = [];
  let runningWithout = currentBalanceCents;
  let runningWith = currentBalanceCents;
  let minBalanceWithoutCents = Number.POSITIVE_INFINITY;
  let minBalanceWithCents = Number.POSITIVE_INFINITY;
  let minBalanceDate = start;
  let firstNegativeDate: string | null = null;

  let cur = start;
  while (cur <= end) {
    const scheduled = scheduledDeltaByDate.get(cur) ?? 0;
    runningWithout += scheduled;
    runningWith += scheduled;
    if (cur === purchaseDate) {
      runningWith -= amountCents;
    }

    if (runningWithout < minBalanceWithoutCents) {
      minBalanceWithoutCents = runningWithout;
    }
    if (runningWith < minBalanceWithCents) {
      minBalanceWithCents = runningWith;
      minBalanceDate = cur;
    }
    if (runningWith < 0 && firstNegativeDate === null) {
      firstNegativeDate = cur;
    }

    series.push({
      date: cur,
      withoutCents: runningWithout,
      withCents: runningWith,
    });
    cur = addDays(cur, 1);
  }

  const goesNegative = minBalanceWithCents < 0;
  const canAfford = !goesNegative;

  if (goesNegative && firstNegativeDate) {
    warnings.push(
      `A conta ${account.name} ficaria negativa em ${dayMonth(firstNegativeDate)} (mínimo previsto de ${money(minBalanceWithCents)} em ${dayMonth(minBalanceDate)}).`,
    );
  } else if (minBalanceWithCents < 20000) {
    warnings.push(
      `A sobra mínima prevista ficaria apertada (${money(minBalanceWithCents)} em ${dayMonth(minBalanceDate)}).`,
    );
  }

  assumptions.push(
    `Saldo atual considerado na conta ${account.name}: ${money(currentBalanceCents)}.`,
  );
  if (billsConsidered > 0) {
    assumptions.push(
      `${billsConsidered} conta(s) fixa(s) pendente(s) no período somando ${money(billsSumCents)}.`,
    );
  }
  if (invoicesConsidered > 0) {
    assumptions.push(
      `${invoicesConsidered} fatura(s) de cartão a vencer no período somando ${money(invoicesSumCents)}.`,
    );
  }
  if (loansSumCents > 0) {
    assumptions.push(`Parcelas de empréstimo no período: ${money(loansSumCents)}.`);
  }
  if (expectedIncomeSumCents > 0) {
    assumptions.push(
      `Recebimentos projetados com base no mês anterior: ${money(expectedIncomeSumCents)}${delayDays > 0 ? ` (com atraso simulado de ${delayDays} dias)` : ''}.`,
    );
  }

  return {
    mode: 'cash',
    amountCents,
    installmentsCount: 1,
    installmentCents: amountCents,
    accountName: account.name,
    canAfford,
    cashCheck: {
      currentBalanceCents,
      minBalanceWithoutCents,
      minBalanceWithCents,
      minBalanceDate,
      goesNegative,
      firstNegativeDate,
      series,
    },
    warnings,
    assumptions,
  };
}

import type { DatabaseSync } from 'node:sqlite';
import type {
  CardBrand,
  CreditCardSummary,
  InvoiceCycleSummary,
  InvoiceStatus,
  OwnerScope,
  PayInvoiceInput,
  PayInvoiceResult,
  TxView,
  ViewScope,
} from '../../src/shared/types';
import {
  bestPurchaseDayFor,
  computeInvoiceMonth,
  invoiceCycleDates,
  todayIso,
} from '../../src/shared/format';

export interface RawCardAccountRow {
  id: number;
  slug: string;
  name: string;
  institution_slug: string;
  kind: string;
  owner: OwnerScope;
  archived: number;
  credit_limit_cents: number | null;
  closing_day: number | null;
  due_day: number | null;
  card_brand: CardBrand | null;
  last_four: string | null;
  payment_account_id: number | null;
  payment_account_name: string | null;
}

interface CardTxAggRow {
  date: string;
  amount_cents: number;
  invoice_month: string | null;
}

interface CardPayAggRow {
  invoice_month: string;
  paid_cents: number;
}

export function normalizeClosingDay(day: number | null | undefined): number {
  const n = Math.trunc(Number(day ?? 25));
  if (!Number.isFinite(n) || n < 1) return 25;
  return Math.min(31, n);
}

export function normalizeDueDay(day: number | null | undefined): number {
  const n = Math.trunc(Number(day ?? 5));
  if (!Number.isFinite(n) || n < 1) return 5;
  return Math.min(31, n);
}

function resolveInvoiceStatus(
  invoiceMonth: string,
  currentMonth: string,
  totalCents: number,
  paidCents: number,
  remainingCents: number,
): InvoiceStatus {
  if (invoiceMonth > currentMonth) {
    if (totalCents > 0 && remainingCents === 0 && paidCents > 0) return 'paga';
    if (paidCents > 0 && remainingCents > 0) return 'parcial';
    return 'futura';
  }
  if (invoiceMonth === currentMonth) {
    if (totalCents > 0 && remainingCents === 0 && paidCents > 0) return 'paga';
    if (paidCents > 0 && remainingCents > 0) return 'parcial';
    return 'aberta';
  }
  // invoiceMonth < currentMonth (fechada)
  if (totalCents === 0 || remainingCents === 0) return 'paga';
  if (paidCents > 0) return 'parcial';
  return 'fechada';
}

export function computeCardCycles(
  db: DatabaseSync,
  card: Pick<RawCardAccountRow, 'id' | 'closing_day' | 'due_day'>,
  asOf = todayIso(),
): {
  currentMonth: string;
  cycles: Map<string, InvoiceCycleSummary>;
} {
  const closingDay = normalizeClosingDay(card.closing_day);
  const dueDay = normalizeDueDay(card.due_day);
  const currentMonth = computeInvoiceMonth(asOf, closingDay, dueDay);

  const txRows = db
    .prepare(
      `SELECT date, amount_cents, invoice_month
       FROM transactions
       WHERE account_id = ? AND type != 'pagamento_fatura'`,
    )
    .all(card.id) as unknown as CardTxAggRow[];

  const payRows = db
    .prepare(
      `SELECT invoice_month, COALESCE(SUM(amount_cents), 0) AS paid_cents
       FROM card_invoice_payments
       WHERE card_account_id = ?
       GROUP BY invoice_month`,
    )
    .all(card.id) as unknown as CardPayAggRow[];

  const netByMonth = new Map<string, { rawNet: number; count: number }>();
  for (const row of txRows) {
    const m =
      row.invoice_month && /^\d{4}-\d{2}$/.test(row.invoice_month)
        ? row.invoice_month
        : computeInvoiceMonth(row.date, closingDay, dueDay);
    const cur = netByMonth.get(m) ?? { rawNet: 0, count: 0 };
    // Purchases are negative (-amount_cents > 0), refunds are positive (-amount_cents < 0)
    cur.rawNet += -row.amount_cents;
    cur.count += 1;
    netByMonth.set(m, cur);
  }

  const paidByMonth = new Map<string, number>();
  for (const row of payRows) {
    paidByMonth.set(row.invoice_month, Number(row.paid_cents) || 0);
  }

  const allMonths = new Set<string>([currentMonth, ...netByMonth.keys(), ...paidByMonth.keys()]);
  const cycles = new Map<string, InvoiceCycleSummary>();

  for (const month of allMonths) {
    const { closingDate, dueDate } = invoiceCycleDates(month, closingDay, dueDay);
    const agg = netByMonth.get(month) ?? { rawNet: 0, count: 0 };
    const totalCents = Math.max(0, agg.rawNet);
    const paidCents = paidByMonth.get(month) ?? 0;
    const remainingCents = Math.max(0, totalCents - paidCents);
    const status = resolveInvoiceStatus(month, currentMonth, totalCents, paidCents, remainingCents);

    cycles.set(month, {
      month,
      closingDate,
      dueDate,
      totalCents,
      paidCents,
      remainingCents,
      status,
      itemsCount: agg.count,
    });
  }

  return { currentMonth, cycles };
}

export function buildCreditCardSummary(
  db: DatabaseSync,
  card: RawCardAccountRow,
  asOf = todayIso(),
): CreditCardSummary {
  const closingDay = normalizeClosingDay(card.closing_day);
  const dueDay = normalizeDueDay(card.due_day);
  const limitTotalCents = Math.max(0, Number(card.credit_limit_cents ?? 0));

  const { currentMonth, cycles } = computeCardCycles(db, card, asOf);
  const currentInvoice = cycles.get(currentMonth)!;

  let limitUsedCents = 0;
  const closedUnpaidInvoices: InvoiceCycleSummary[] = [];
  const upcomingInvoices: InvoiceCycleSummary[] = [];
  const pastInvoices: InvoiceCycleSummary[] = [];

  for (const cycle of cycles.values()) {
    limitUsedCents += cycle.remainingCents;
    if (cycle.month === currentMonth) continue;
    if (cycle.month > currentMonth) {
      if (cycle.itemsCount > 0 || cycle.paidCents > 0) {
        upcomingInvoices.push(cycle);
      }
    } else {
      // cycle.month < currentMonth (closed)
      if (cycle.remainingCents > 0) {
        closedUnpaidInvoices.push(cycle);
      } else if (cycle.itemsCount > 0 || cycle.paidCents > 0) {
        pastInvoices.push(cycle);
      }
    }
  }

  closedUnpaidInvoices.sort((a, b) => a.month.localeCompare(b.month));
  upcomingInvoices.sort((a, b) => a.month.localeCompare(b.month));
  pastInvoices.sort((a, b) => b.month.localeCompare(a.month));

  const limitAvailableCents = Math.max(0, limitTotalCents - limitUsedCents);
  const usagePct =
    limitTotalCents > 0 ? Math.round((limitUsedCents / limitTotalCents) * 1000) / 10 : 0;

  return {
    accountId: card.id,
    slug: card.slug,
    name: card.name,
    institutionSlug: card.institution_slug,
    owner: card.owner,
    cardBrand: card.card_brand ?? null,
    lastFour: card.last_four ?? null,
    paymentAccountId: card.payment_account_id ?? null,
    paymentAccountName: card.payment_account_name ?? null,
    limitTotalCents,
    limitUsedCents,
    limitAvailableCents,
    usagePct,
    closingDay,
    dueDay,
    bestPurchaseDay: bestPurchaseDayFor(closingDay),
    currentInvoice,
    closedUnpaidInvoices,
    upcomingInvoices,
    pastInvoices,
  };
}

export function listCreditCardsQuery(
  db: DatabaseSync,
  scope: ViewScope = 'all',
  asOf = todayIso(),
  includeArchived = false,
): CreditCardSummary[] {
  const where: string[] = [`a.kind = 'cartao_credito'`];
  const params: (string | number)[] = [];
  if (!includeArchived) {
    where.push(`a.archived = 0`);
  }
  if (scope !== 'all') {
    where.push(`a.owner = ?`);
    params.push(scope);
  }

  const rows = db
    .prepare(
      `SELECT a.id, a.slug, a.name, a.institution_slug, a.kind, a.owner, a.archived,
              a.credit_limit_cents, a.closing_day, a.due_day, a.card_brand, a.last_four,
              a.payment_account_id, p.name AS payment_account_name
       FROM accounts a
       LEFT JOIN accounts p ON p.id = a.payment_account_id
       WHERE ${where.join(' AND ')}
       ORDER BY a.sort ASC, a.name ASC`,
    )
    .all(...params) as unknown as RawCardAccountRow[];

  return rows.map((row) => buildCreditCardSummary(db, row, asOf));
}

export function getCreditCardSummaryById(
  db: DatabaseSync,
  cardAccountId: number,
  asOf = todayIso(),
): CreditCardSummary | null {
  const row = db
    .prepare(
      `SELECT a.id, a.slug, a.name, a.institution_slug, a.kind, a.owner, a.archived,
              a.credit_limit_cents, a.closing_day, a.due_day, a.card_brand, a.last_four,
              a.payment_account_id, p.name AS payment_account_name
       FROM accounts a
       LEFT JOIN accounts p ON p.id = a.payment_account_id
       WHERE a.id = ? AND a.kind = 'cartao_credito'`,
    )
    .get(cardAccountId) as unknown as RawCardAccountRow | undefined;
  if (!row) return null;
  return buildCreditCardSummary(db, row, asOf);
}

export function getInvoiceCycleSummary(
  db: DatabaseSync,
  cardAccountId: number,
  invoiceMonth: string,
  asOf = todayIso(),
): InvoiceCycleSummary {
  const row = db
    .prepare(
      `SELECT id, closing_day, due_day
       FROM accounts
       WHERE id = ? AND kind = 'cartao_credito'`,
    )
    .get(cardAccountId) as { id: number; closing_day: number | null; due_day: number | null } | undefined;

  if (!row) {
    throw new Error(`Cartão de crédito não encontrado (id=${cardAccountId}).`);
  }

  const closingDay = normalizeClosingDay(row.closing_day);
  const dueDay = normalizeDueDay(row.due_day);
  const { currentMonth, cycles } = computeCardCycles(db, row, asOf);
  const found = cycles.get(invoiceMonth);
  if (found) return found;

  const { closingDate, dueDate } = invoiceCycleDates(invoiceMonth, closingDay, dueDay);
  return {
    month: invoiceMonth,
    closingDate,
    dueDate,
    totalCents: 0,
    paidCents: 0,
    remainingCents: 0,
    status: resolveInvoiceStatus(invoiceMonth, currentMonth, 0, 0, 0),
    itemsCount: 0,
  };
}

export function getInvoiceDetailsQuery(
  db: DatabaseSync,
  cardAccountId: number,
  invoiceMonth: string,
  fetchTxViews: (ids: number[]) => TxView[],
  asOf = todayIso(),
): { invoice: InvoiceCycleSummary; transactions: TxView[] } {
  const card = db
    .prepare(`SELECT id, closing_day, due_day FROM accounts WHERE id = ? AND kind = 'cartao_credito'`)
    .get(cardAccountId) as { id: number; closing_day: number | null; due_day: number | null } | undefined;

  if (!card) {
    throw new Error(`Cartão de crédito não encontrado (id=${cardAccountId}).`);
  }

  const closingDay = normalizeClosingDay(card.closing_day);
  const dueDay = normalizeDueDay(card.due_day);
  const invoice = getInvoiceCycleSummary(db, cardAccountId, invoiceMonth, asOf);

  const candidates = db
    .prepare(
      `SELECT id, date, invoice_month
       FROM transactions
       WHERE account_id = ? AND type != 'pagamento_fatura'
       ORDER BY date DESC, id DESC`,
    )
    .all(cardAccountId) as unknown as Array<{ id: number; date: string; invoice_month: string | null }>;

  const matchingIds: number[] = [];
  for (const c of candidates) {
    const m =
      c.invoice_month && /^\d{4}-\d{2}$/.test(c.invoice_month)
        ? c.invoice_month
        : computeInvoiceMonth(c.date, closingDay, dueDay);
    if (m === invoiceMonth) matchingIds.push(c.id);
  }

  return {
    invoice,
    transactions: fetchTxViews(matchingIds),
  };
}

export function executePayCardInvoice(
  db: DatabaseSync,
  input: PayInvoiceInput,
  resolveAccount: (ref: string | number) => {
    id: number;
    slug: string;
    name: string;
    kind: string;
    owner: OwnerScope;
  } | null,
  asOf = todayIso(),
): PayInvoiceResult {
  const card = resolveAccount(input.cardAccount);
  if (!card || card.kind !== 'cartao_credito') {
    throw new Error('Cartão de crédito informado não existe ou não é do tipo cartão de crédito.');
  }

  const paymentAcc = resolveAccount(input.paymentAccount);
  if (!paymentAcc) {
    throw new Error('Conta bancária de pagamento não encontrada.');
  }
  if (paymentAcc.kind === 'cartao_credito') {
    throw new Error('A conta de pagamento da fatura precisa ser uma conta bancária ou dinheiro, não outro cartão.');
  }

  const amountCents = Math.round(Number(input.amountCents));
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    throw new Error('O valor do pagamento da fatura deve ser maior que zero.');
  }

  if (!/^\d{4}-\d{2}$/.test(input.invoiceMonth)) {
    throw new Error('Mês da fatura inválido (esperado YYYY-MM).');
  }

  const date = input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : todayIso();
  const extRef = input.externalRef?.trim() || null;

  // Idempotency check on externalRef
  if (extRef) {
    const existing = db
      .prepare(
        `SELECT id, bank_transaction_id, card_account_id, invoice_month
         FROM card_invoice_payments
         WHERE external_ref = ?`,
      )
      .get(extRef) as
      | { id: number; bank_transaction_id: number; card_account_id: number; invoice_month: string }
      | undefined;

    if (existing) {
      return {
        status: 'duplicado',
        paymentId: existing.id,
        bankTransactionId: existing.bank_transaction_id,
        invoice: getInvoiceCycleSummary(db, existing.card_account_id, existing.invoice_month, asOf),
      };
    }
  }

  const description = `Pagamento fatura ${card.name} (${input.invoiceMonth})`;
  const txExternalId = extRef ? `invpay:${extRef}` : null;

  db.exec('BEGIN');
  try {
    const txRes = db
      .prepare(
        `INSERT INTO transactions (
           account_id, date, time, amount_cents, currency, type, kind,
           category_id, merchant, counterparty, description, origin, status,
           review_reason, ai_confidence, statement_matched, invoice_month,
           notes, locked, external_id
         ) VALUES (?, ?, NULL, ?, 'BRL', 'pagamento_fatura', 'fatura',
                   NULL, ?, ?, ?, 'manual', 'confirmado',
                   NULL, 1.0, 0, ?, ?, 0, ?)`,
      )
      .run(
        paymentAcc.id,
        date,
        -amountCents,
        card.name,
        card.name,
        description,
        input.invoiceMonth,
        input.notes?.trim() || null,
        txExternalId,
      );

    const bankTransactionId = Number(txRes.lastInsertRowid);

    const payRes = db
      .prepare(
        `INSERT INTO card_invoice_payments (
           card_account_id, payment_account_id, bank_transaction_id,
           invoice_month, amount_cents, date, notes, external_ref
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        card.id,
        paymentAcc.id,
        bankTransactionId,
        input.invoiceMonth,
        amountCents,
        date,
        input.notes?.trim() || null,
        extRef,
      );

    const paymentId = Number(payRes.lastInsertRowid);
    db.exec('COMMIT');

    const invoice = getInvoiceCycleSummary(db, card.id, input.invoiceMonth, asOf);
    return {
      status: 'criado',
      paymentId,
      bankTransactionId,
      invoice,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

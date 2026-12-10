import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type {
  AccountInput,
  AccountKind,
  AccountView,
  AppProfile,
  BillInput,
  BillView,
  CardBrand,
  CategoryKind,
  CategoryScope,
  CategoryView,
  CodexIntegrationInfo,
  CreateTxInput,
  CreateTxResult,
  CreditCardSummary,
  DashboardData,
  GoalInput,
  GoalView,
  ImportResultView,
  InvoiceCycleSummary,
  LoanInput,
  LoanView,
  OwnerScope,
  PayInvoiceInput,
  PayInvoiceResult,
  PurchaseSimulationInput,
  PurchaseSimulationResult,
  RuleView,
  SetupWizardPayload,
  TxFilterParams,
  TxListResult,
  TxOrigin,
  TxStatus,
  TxType,
  TxView,
  UpdateTxInput,
  ViewScope,
} from '../../src/shared/types';
import {
  addDays,
  clampDayInMonth,
  computeInvoiceMonth,
  daysBetween,
  matchPattern,
  monthRange,
  normalizeText,
  onlyDigits,
  parseMoneyToCents,
  prettyName,
  shiftMonth,
  slugify,
  splitInstallments,
  todayIso,
  tokens,
} from '../../src/shared/format';
import { applyPragmas, initSchema } from './schema';
import { seedDatabase } from './seed';
import {
  buildCreditCardSummary,
  executePayCardInvoice,
  getInvoiceDetailsQuery,
  listCreditCardsQuery,
  normalizeClosingDay,
  normalizeDueDay,
  type RawCardAccountRow,
} from './credit-cards';
import {
  importAiJsonBatch,
  importStatementFile,
  type ClassificationOutput,
  type ImportHost,
  type ImportResolvedAccount,
} from './import-engine';
import {
  computeBalanceSeries,
  computeBudgets,
  computeCategoriesComparison,
  computeFlowForRange,
  computeMonthPlan,
  computeMonthlyTrend,
  computeSpendingPace,
  computeStatementMismatches,
  refreshAndListInsights,
} from './analytics';
import { runPurchaseSimulationQuery } from './simulation';

const DEFAULT_PROFILE: AppProfile = {
  userName: '',
  companyName: '',
  cpf: '',
  cnpj: '',
  ownNameAliases: [],
  enableBusiness: true,
  setupCompleted: false,
  theme: 'light',
  defaultScope: 'pessoal',
  localApiPort: 3488,
};

interface RawAccountRow {
  id: number;
  slug: string;
  name: string;
  institution_slug: string;
  kind: AccountKind;
  owner: OwnerScope;
  restricted: number;
  currency: string;
  opening_balance_cents: number;
  opening_date: string | null;
  archived: number;
  sort: number;
  notes: string | null;
  credit_limit_cents: number | null;
  closing_day: number | null;
  due_day: number | null;
  card_brand: CardBrand | null;
  last_four: string | null;
  payment_account_id: number | null;
  payment_account_name: string | null;
  tx_sum_cents: number;
  last_tx_date: string | null;
  last_import_date: string | null;
}

interface RawTxJoinRow {
  id: number;
  account_id: number;
  account_slug: string;
  account_name: string;
  account_institution_slug: string;
  account_kind: AccountKind;
  account_owner: OwnerScope;
  date: string;
  time: string | null;
  amount_cents: number;
  currency: string;
  type: TxType;
  kind: string | null;
  category_id: number | null;
  category_slug: string | null;
  category_name: string | null;
  category_parent_slug: string | null;
  merchant: string | null;
  counterparty: string | null;
  description: string;
  origin: TxOrigin;
  status: TxStatus;
  review_reason: string | null;
  ai_confidence: number | null;
  statement_matched: number;
  transfer_group: string | null;
  transfer_peer_id: number | null;
  linked_id: number | null;
  invoice_month: string | null;
  installment_group_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  notes: string | null;
  locked: number;
  external_id: string | null;
  created_at: string;
}

interface RawRuleRow {
  id: number;
  pattern: string;
  label: string;
  category_id: number;
  category_slug: string;
  category_name: string;
  category_kind: CategoryKind;
  tx_type: TxType | null;
  force_review: number;
  confidence: number;
  note: string | null;
  source: 'seed' | 'aprendida' | 'heuristica';
  hits: number;
}

function mapTxRow(r: RawTxJoinRow): TxView {
  return {
    id: r.id,
    accountId: r.account_id,
    account: {
      id: r.account_id,
      slug: r.account_slug,
      name: r.account_name,
      institutionSlug: r.account_institution_slug,
      kind: r.account_kind,
      owner: r.account_owner,
    },
    date: r.date,
    time: r.time,
    amountCents: Number(r.amount_cents),
    currency: r.currency || 'BRL',
    type: r.type,
    kind: r.kind,
    category:
      r.category_id != null && r.category_slug && r.category_name
        ? {
            id: r.category_id,
            slug: r.category_slug,
            name: r.category_name,
            parentSlug: r.category_parent_slug ?? null,
          }
        : null,
    merchant: r.merchant,
    counterparty: r.counterparty,
    description: r.description,
    origin: r.origin,
    status: r.status,
    reviewReason: r.review_reason,
    aiConfidence: r.ai_confidence != null ? Number(r.ai_confidence) : null,
    statementMatched: Boolean(r.statement_matched),
    transferGroup: r.transfer_group,
    transferPeerId: r.transfer_peer_id,
    linkedId: r.linked_id,
    invoiceMonth: r.invoice_month,
    installmentGroupId: r.installment_group_id,
    installmentNumber: r.installment_number,
    installmentTotal: r.installment_total,
    notes: r.notes,
    locked: Boolean(r.locked),
    externalId: r.external_id,
    createdAt: r.created_at,
  };
}

const TX_SELECT_SQL = `
  SELECT
    t.id, t.account_id,
    a.slug AS account_slug, a.name AS account_name, a.institution_slug AS account_institution_slug,
    a.kind AS account_kind, a.owner AS account_owner,
    t.date, t.time, t.amount_cents, t.currency, t.type, t.kind,
    t.category_id, c.slug AS category_slug, c.name AS category_name, pc.slug AS category_parent_slug,
    t.merchant, t.counterparty, t.description, t.origin, t.status,
    t.review_reason, t.ai_confidence, t.statement_matched,
    t.transfer_group, t.transfer_peer_id, t.linked_id,
    t.invoice_month, t.installment_group_id, t.installment_number, t.installment_total,
    t.notes, t.locked, t.external_id, t.created_at
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN categories pc ON pc.id = c.parent_id
`;

export class FriendoDatabase {
  private readonly dbPath: string;
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new DatabaseSync(dbPath);
    applyPragmas(this.db);
    initSchema(this.db);
    seedDatabase(this.db);
  }

  getPath(): string {
    return this.dbPath;
  }

  close(): void {
    if (!this.closed) {
      this.db.close();
      this.closed = true;
    }
  }

  getRawDb(): DatabaseSync {
    return this.db;
  }

  backupTo(destPath: string): void {
    const resolved = path.resolve(destPath);
    const dir = path.dirname(resolved);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
    const escaped = resolved.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);
  }

  static isValidBackupFile(filePath: string): boolean {
    try {
      if (!filePath || !fs.existsSync(filePath)) return false;
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size < 100) return false;

      const fd = fs.openSync(filePath, 'r');
      const header = Buffer.alloc(16);
      try {
        fs.readSync(fd, header, 0, 16, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (header.toString('utf8') !== 'SQLite format 3\0') {
        return false;
      }

      const checkDb = new DatabaseSync(filePath, { readOnly: true });
      try {
        const tables = checkDb
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
          .all() as unknown as Array<{ name: string }>;
        const names = new Set(tables.map((t) => t.name));
        for (const req of ['app_meta', 'accounts', 'categories', 'transactions']) {
          if (!names.has(req)) return false;
        }
        const integrity = checkDb.prepare(`PRAGMA quick_check`).get() as
          | { quick_check?: string }
          | undefined;
        return integrity?.quick_check === 'ok';
      } finally {
        checkDb.close();
      }
    } catch {
      return false;
    }
  }

  // ==================== META & PROFILE ====================

  getMeta(key: string): string | null {
    const row = this.db
      .prepare(`SELECT value FROM app_meta WHERE key = ?`)
      .get(key) as { value: string } | undefined;
    return row ? row.value : null;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
      )
      .run(key, value);
  }

  getProfile(): AppProfile {
    const raw = this.getMeta('profile');
    if (!raw) return { ...DEFAULT_PROFILE, ownNameAliases: [] };
    try {
      const parsed = JSON.parse(raw) as Partial<AppProfile>;
      return {
        userName: typeof parsed.userName === 'string' ? parsed.userName : DEFAULT_PROFILE.userName,
        companyName:
          typeof parsed.companyName === 'string' ? parsed.companyName : DEFAULT_PROFILE.companyName,
        cpf: typeof parsed.cpf === 'string' ? onlyDigits(parsed.cpf) : '',
        cnpj: typeof parsed.cnpj === 'string' ? onlyDigits(parsed.cnpj) : '',
        ownNameAliases: Array.isArray(parsed.ownNameAliases)
          ? parsed.ownNameAliases.map((s) => String(s).trim()).filter(Boolean)
          : [],
        enableBusiness:
          typeof parsed.enableBusiness === 'boolean'
            ? parsed.enableBusiness
            : DEFAULT_PROFILE.enableBusiness,
        setupCompleted:
          typeof parsed.setupCompleted === 'boolean'
            ? parsed.setupCompleted
            : DEFAULT_PROFILE.setupCompleted,
        theme: parsed.theme === 'dark' ? 'dark' : 'light',
        defaultScope:
          parsed.defaultScope === 'pj' || parsed.defaultScope === 'all'
            ? parsed.defaultScope
            : 'pessoal',
        localApiPort:
          typeof parsed.localApiPort === 'number' &&
          Number.isFinite(parsed.localApiPort) &&
          parsed.localApiPort >= 1024 &&
          parsed.localApiPort <= 65535
            ? Math.trunc(parsed.localApiPort)
            : DEFAULT_PROFILE.localApiPort,
      };
    } catch {
      return { ...DEFAULT_PROFILE, ownNameAliases: [] };
    }
  }

  updateProfile(patch: Partial<AppProfile>): AppProfile {
    const cur = this.getProfile();
    const next: AppProfile = {
      ...cur,
      ...patch,
      userName: patch.userName !== undefined ? patch.userName.trim() : cur.userName,
      companyName: patch.companyName !== undefined ? patch.companyName.trim() : cur.companyName,
      cpf: patch.cpf !== undefined ? onlyDigits(patch.cpf) : cur.cpf,
      cnpj: patch.cnpj !== undefined ? onlyDigits(patch.cnpj) : cur.cnpj,
      ownNameAliases:
        patch.ownNameAliases !== undefined
          ? Array.from(new Set(patch.ownNameAliases.map((s) => s.trim()).filter(Boolean)))
          : cur.ownNameAliases,
      theme: patch.theme === 'dark' || patch.theme === 'light' ? patch.theme : cur.theme,
      defaultScope:
        patch.defaultScope === 'pessoal' ||
        patch.defaultScope === 'pj' ||
        patch.defaultScope === 'all'
          ? patch.defaultScope
          : cur.defaultScope,
      localApiPort:
        patch.localApiPort !== undefined &&
        Number.isFinite(patch.localApiPort) &&
        patch.localApiPort >= 1024 &&
        patch.localApiPort <= 65535
          ? Math.trunc(patch.localApiPort)
          : cur.localApiPort,
    };
    this.setMeta('profile', JSON.stringify(next));
    return next;
  }

  completeSetup(payload: SetupWizardPayload): { profile: AppProfile; createdAccounts: AccountView[] } {
    this.db.exec('BEGIN');
    try {
      const profile = this.updateProfile({
        userName: payload.profile.userName,
        companyName: payload.profile.companyName,
        cpf: payload.profile.cpf,
        cnpj: payload.profile.cnpj,
        enableBusiness: payload.profile.enableBusiness,
        setupCompleted: true,
      });

      const createdAccounts: AccountView[] = [];

      for (const accInput of payload.accounts ?? []) {
        const created = this.createAccountInternal(accInput);
        createdAccounts.push(created);
      }

      for (const cardInput of payload.creditCards ?? []) {
        const created = this.createAccountInternal({
          ...cardInput,
          kind: 'cartao_credito',
        });
        createdAccounts.push(created);
      }

      this.db.exec('COMMIT');
      // Refresh views so creditCard summaries reflect any opening adjustments
      const refreshed = createdAccounts
        .map((a) => this.getAccount(a.id))
        .filter((a): a is AccountView => a !== null);
      return { profile, createdAccounts: refreshed };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ==================== ACCOUNTS ====================

  private mapAccountRow(row: RawAccountRow, asOf = todayIso()): AccountView {
    const isCard = row.kind === 'cartao_credito';
    let creditCard: CreditCardSummary | null = null;
    let balanceCents = (Number(row.opening_balance_cents) || 0) + (Number(row.tx_sum_cents) || 0);

    if (isCard) {
      const cardRow: RawCardAccountRow = {
        id: row.id,
        slug: row.slug,
        name: row.name,
        institution_slug: row.institution_slug,
        kind: row.kind,
        owner: row.owner,
        archived: row.archived,
        credit_limit_cents: row.credit_limit_cents,
        closing_day: row.closing_day,
        due_day: row.due_day,
        card_brand: row.card_brand,
        last_four: row.last_four,
        payment_account_id: row.payment_account_id,
        payment_account_name: row.payment_account_name,
      };
      creditCard = buildCreditCardSummary(this.db, cardRow, asOf);
      balanceCents = -creditCard.limitUsedCents;
    }

    const stale =
      !row.archived &&
      row.kind !== 'dinheiro' &&
      row.last_tx_date != null &&
      daysBetween(row.last_tx_date, asOf) > 14;

    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      institutionSlug: row.institution_slug,
      kind: row.kind,
      owner: row.owner,
      restricted: Boolean(row.restricted),
      currency: row.currency || 'BRL',
      openingBalanceCents: Number(row.opening_balance_cents) || 0,
      openingDate: row.opening_date,
      archived: Boolean(row.archived),
      sort: Number(row.sort) || 100,
      notes: row.notes,
      creditLimitCents: row.credit_limit_cents != null ? Number(row.credit_limit_cents) : null,
      closingDay: row.closing_day != null ? Number(row.closing_day) : null,
      dueDay: row.due_day != null ? Number(row.due_day) : null,
      cardBrand: row.card_brand ?? null,
      lastFour: row.last_four ?? null,
      paymentAccountId: row.payment_account_id ?? null,
      balanceCents,
      lastTransactionDate: row.last_tx_date ?? null,
      lastImportDate: row.last_import_date ?? null,
      stale,
      creditCard,
    };
  }

  listAccounts(scope: ViewScope = 'all', includeArchived = false): AccountView[] {
    const where: string[] = [];
    const params: SQLInputValue[] = [];
    if (!includeArchived) where.push(`a.archived = 0`);
    if (scope !== 'all') {
      where.push(`a.owner = ?`);
      params.push(scope);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT a.*, p.name AS payment_account_name,
                COALESCE((SELECT SUM(t.amount_cents) FROM transactions t WHERE t.account_id = a.id), 0) AS tx_sum_cents,
                (SELECT MAX(t.date) FROM transactions t WHERE t.account_id = a.id) AS last_tx_date,
                (SELECT MAX(COALESCE(i.period_end, substr(i.created_at, 1, 10))) FROM imports i WHERE i.account_id = a.id) AS last_import_date
         FROM accounts a
         LEFT JOIN accounts p ON p.id = a.payment_account_id
         ${whereSql}
         ORDER BY a.archived ASC, a.sort ASC, a.name ASC`,
      )
      .all(...params) as unknown as RawAccountRow[];

    const asOf = todayIso();
    return rows.map((r) => this.mapAccountRow(r, asOf));
  }

  getAccount(idOrSlug: number | string): AccountView | null {
    let row: RawAccountRow | undefined;
    const baseSql = `
      SELECT a.*, p.name AS payment_account_name,
             COALESCE((SELECT SUM(t.amount_cents) FROM transactions t WHERE t.account_id = a.id), 0) AS tx_sum_cents,
             (SELECT MAX(t.date) FROM transactions t WHERE t.account_id = a.id) AS last_tx_date,
             (SELECT MAX(COALESCE(i.period_end, substr(i.created_at, 1, 10))) FROM imports i WHERE i.account_id = a.id) AS last_import_date
      FROM accounts a
      LEFT JOIN accounts p ON p.id = a.payment_account_id
    `;

    if (typeof idOrSlug === 'number' || /^\d+$/.test(String(idOrSlug).trim())) {
      const id = Number(idOrSlug);
      row = this.db.prepare(`${baseSql} WHERE a.id = ?`).get(id) as unknown as
        | RawAccountRow
        | undefined;
    }

    if (!row && typeof idOrSlug === 'string') {
      const trimmed = idOrSlug.trim();
      row = this.db.prepare(`${baseSql} WHERE a.slug = ?`).get(trimmed) as unknown as
        | RawAccountRow
        | undefined;

      if (!row) {
        const norm = normalizeText(trimmed);
        const all = this.db.prepare(baseSql).all() as unknown as RawAccountRow[];
        row = all.find(
          (a) =>
            normalizeText(a.name) === norm ||
            normalizeText(a.slug) === norm ||
            slugify(a.name) === slugify(trimmed),
        );
      }
    }

    return row ? this.mapAccountRow(row, todayIso()) : null;
  }

  private generateUniqueSlug(name: string): string {
    const base = slugify(name);
    let candidate = base;
    let suffix = 2;
    const check = this.db.prepare(`SELECT 1 FROM accounts WHERE slug = ?`);
    while (check.get(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix++;
    }
    return candidate;
  }

  private createAccountInternal(input: AccountInput): AccountView {
    const name = input.name.trim();
    if (!name) throw new Error('Nome da conta é obrigatório.');

    const slug = this.generateUniqueSlug(name);
    const kind: AccountKind = input.kind;
    const owner: OwnerScope = input.owner === 'pj' ? 'pj' : 'pessoal';
    const isCard = kind === 'cartao_credito';
    const restricted = isCard ? 0 : input.restricted || kind === 'beneficios' ? 1 : 0;
    const openingBalanceCents = isCard ? 0 : Math.round(Number(input.openingBalanceCents ?? 0) || 0);
    const openingDate = input.openingDate?.trim() || null;
    const creditLimitCents = isCard
      ? Math.max(0, Math.round(Number(input.creditLimitCents ?? 0) || 0))
      : null;
    const closingDay = isCard ? normalizeClosingDay(input.closingDay) : null;
    const dueDay = isCard ? normalizeDueDay(input.dueDay) : null;
    const cardBrand = isCard ? (input.cardBrand ?? null) : null;
    const lastFour = isCard && input.lastFour ? onlyDigits(input.lastFour).slice(-4) || null : null;
    const paymentAccountId = isCard ? (input.paymentAccountId ?? null) : null;

    const res = this.db
      .prepare(
        `INSERT INTO accounts (
           slug, name, institution_slug, kind, owner, restricted, currency,
           opening_balance_cents, opening_date, archived, sort, notes,
           credit_limit_cents, closing_day, due_day, card_brand, last_four, payment_account_id
         ) VALUES (?, ?, ?, ?, ?, ?, 'BRL', ?, ?, 0, 100, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        slug,
        name,
        input.institutionSlug || 'outro',
        kind,
        owner,
        restricted,
        openingBalanceCents,
        openingDate,
        input.notes?.trim() || null,
        creditLimitCents,
        closingDay,
        dueDay,
        cardBrand,
        lastFour,
        paymentAccountId,
      );

    const newId = Number(res.lastInsertRowid);

    // Handle initialUsedLimitCents cleanly via an opening invoice adjustment on the current billing cycle
    const initialUsed = isCard ? Math.round(Number(input.initialUsedLimitCents ?? 0) || 0) : 0;
    if (isCard && initialUsed > 0 && closingDay && dueDay) {
      const refDate = openingDate || todayIso();
      const invMonth = computeInvoiceMonth(refDate, closingDay, dueDay);
      this.db
        .prepare(
          `INSERT INTO transactions (
             account_id, date, time, amount_cents, currency, type, kind,
             category_id, merchant, counterparty, description, origin, status,
             review_reason, ai_confidence, statement_matched, invoice_month, notes, locked
           ) VALUES (?, ?, NULL, ?, 'BRL', 'despesa', 'ajuste_inicial',
                     NULL, ?, NULL, 'Saldo inicial da fatura', 'manual', 'confirmado',
                     NULL, 1.0, 0, ?, 'Limite já utilizado informado na criação do cartão', 0)`,
        )
        .run(newId, refDate, -Math.abs(initialUsed), name, invMonth);
    }

    const created = this.getAccount(newId);
    if (!created) throw new Error('Erro ao carregar conta recém-criada.');
    return created;
  }

  createAccount(input: AccountInput): AccountView {
    this.db.exec('BEGIN');
    try {
      const created = this.createAccountInternal(input);
      this.db.exec('COMMIT');
      return created;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateAccount(id: number, patch: Partial<AccountInput> & { archived?: boolean }): AccountView {
    const existing = this.getAccount(id);
    if (!existing) throw new Error(`Conta não encontrada (id=${id}).`);

    const kind = patch.kind ?? existing.kind;
    const isCard = kind === 'cartao_credito';
    const restricted =
      isCard
        ? 0
        : patch.restricted !== undefined
          ? patch.restricted
            ? 1
            : 0
          : kind === 'beneficios'
            ? 1
            : existing.restricted
              ? 1
              : 0;

    this.db
      .prepare(
        `UPDATE accounts SET
           name = ?,
           institution_slug = ?,
           kind = ?,
           owner = ?,
           restricted = ?,
           opening_balance_cents = ?,
           opening_date = ?,
           archived = ?,
           notes = ?,
           credit_limit_cents = ?,
           closing_day = ?,
           due_day = ?,
           card_brand = ?,
           last_four = ?,
           payment_account_id = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
        patch.institutionSlug ?? existing.institutionSlug,
        kind,
        patch.owner ?? existing.owner,
        restricted,
        isCard
          ? 0
          : patch.openingBalanceCents !== undefined
            ? Math.round(patch.openingBalanceCents)
            : existing.openingBalanceCents,
        patch.openingDate !== undefined ? patch.openingDate : existing.openingDate,
        patch.archived !== undefined ? (patch.archived ? 1 : 0) : existing.archived ? 1 : 0,
        patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes,
        isCard
          ? patch.creditLimitCents !== undefined
            ? Math.max(0, Math.round(patch.creditLimitCents ?? 0))
            : existing.creditLimitCents
          : null,
        isCard
          ? patch.closingDay !== undefined
            ? normalizeClosingDay(patch.closingDay)
            : normalizeClosingDay(existing.closingDay)
          : null,
        isCard
          ? patch.dueDay !== undefined
            ? normalizeDueDay(patch.dueDay)
            : normalizeDueDay(existing.dueDay)
          : null,
        isCard ? (patch.cardBrand !== undefined ? patch.cardBrand : existing.cardBrand) : null,
        isCard
          ? patch.lastFour !== undefined
            ? onlyDigits(patch.lastFour).slice(-4) || null
            : existing.lastFour
          : null,
        isCard
          ? patch.paymentAccountId !== undefined
            ? patch.paymentAccountId
            : existing.paymentAccountId
          : null,
        id,
      );

    const updated = this.getAccount(id);
    if (!updated) throw new Error('Conta não encontrada após atualização.');
    return updated;
  }

  removeAccount(id: number): { ok: boolean; error?: string } {
    const existing = this.getAccount(id);
    if (!existing) return { ok: false, error: 'Conta não encontrada.' };

    const txCount = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM transactions WHERE account_id = ?`)
      .get(id) as { cnt: number };
    const payCount = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM card_invoice_payments WHERE card_account_id = ? OR payment_account_id = ?`,
      )
      .get(id, id) as { cnt: number };

    if ((txCount?.cnt ?? 0) > 0 || (payCount?.cnt ?? 0) > 0) {
      return {
        ok: false,
        error:
          'Esta conta possui lançamentos registrados e não pode ser excluída. Arquive a conta para preservar o histórico financeiro.',
      };
    }

    this.db.prepare(`DELETE FROM accounts WHERE id = ?`).run(id);
    return { ok: true };
  }

  // ==================== CREDIT CARDS ====================

  listCreditCards(scope: ViewScope = 'all', asOf = todayIso()): CreditCardSummary[] {
    return listCreditCardsQuery(this.db, scope, asOf, false);
  }

  getInvoiceDetails(
    cardAccountId: number,
    invoiceMonth: string,
  ): { invoice: InvoiceCycleSummary; transactions: TxView[] } {
    return getInvoiceDetailsQuery(
      this.db,
      cardAccountId,
      invoiceMonth,
      (ids) => this.fetchTxViewsByIds(ids),
      todayIso(),
    );
  }

  payCardInvoice(input: PayInvoiceInput): PayInvoiceResult {
    return executePayCardInvoice(
      this.db,
      input,
      (ref) => {
        const acc = this.getAccount(ref);
        if (!acc) return null;
        return { id: acc.id, slug: acc.slug, name: acc.name, kind: acc.kind, owner: acc.owner };
      },
      todayIso(),
    );
  }

  // ==================== CATEGORIES & RULES ====================

  listCategories(): CategoryView[] {
    const rows = this.db
      .prepare(
        `SELECT c.id, c.slug, c.name, c.parent_id, pc.slug AS parent_slug,
                c.kind, c.scope, c.icon, c.color, c.sort
         FROM categories c
         LEFT JOIN categories pc ON pc.id = c.parent_id
         ORDER BY c.kind ASC, c.sort ASC, c.name ASC`,
      )
      .all() as unknown as Array<{
      id: number;
      slug: string;
      name: string;
      parent_id: number | null;
      parent_slug: string | null;
      kind: CategoryKind;
      scope: CategoryScope;
      icon: string;
      color: string;
      sort: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      parentId: r.parent_id,
      parentSlug: r.parent_slug,
      kind: r.kind,
      scope: r.scope,
      icon: r.icon,
      color: r.color,
      sort: Number(r.sort) || 100,
    }));
  }

  private resolveCategory(ref: string | number | null | undefined): CategoryView | null {
    if (ref == null || ref === '') return null;
    const categories = this.listCategories();
    if (typeof ref === 'number' || /^\d+$/.test(String(ref).trim())) {
      const id = Number(ref);
      const found = categories.find((c) => c.id === id);
      if (found) return found;
    }
    const raw = String(ref).trim();
    const bySlug = categories.find((c) => c.slug === raw || c.slug === slugify(raw));
    if (bySlug) return bySlug;
    const norm = normalizeText(raw);
    return categories.find((c) => normalizeText(c.name) === norm) ?? null;
  }

  listRules(): RuleView[] {
    const rows = this.db
      .prepare(
        `SELECT r.id, r.pattern, r.label, r.category_id, c.slug AS category_slug,
                c.name AS category_name, c.kind AS category_kind,
                r.tx_type, r.force_review, r.confidence, r.note, r.source, r.hits
         FROM rules r
         JOIN categories c ON c.id = r.category_id
         ORDER BY CASE r.source WHEN 'aprendida' THEN 0 WHEN 'seed' THEN 1 ELSE 2 END,
                  r.hits DESC, LENGTH(r.pattern) DESC, r.id DESC`,
      )
      .all() as unknown as RawRuleRow[];

    return rows.map((r) => ({
      id: r.id,
      pattern: r.pattern,
      label: r.label || prettyName(r.pattern),
      categoryId: r.category_id,
      categorySlug: r.category_slug,
      categoryName: r.category_name,
      txType: r.tx_type,
      forceReview: Boolean(r.force_review),
      confidence: Number(r.confidence),
      note: r.note,
      source: r.source,
      hits: Number(r.hits) || 0,
    }));
  }

  createRule(input: {
    pattern: string;
    label?: string;
    category: string;
    txType?: TxType | null;
  }): RuleView {
    const normPattern = normalizeText(input.pattern);
    if (!normPattern) throw new Error('Padrão da regra não pode ficar vazio.');
    const cat = this.resolveCategory(input.category);
    if (!cat) throw new Error(`Categoria não encontrada: "${input.category}".`);

    const label = input.label?.trim() || prettyName(normPattern);
    const existing = this.db
      .prepare(`SELECT id FROM rules WHERE pattern = ? AND source = 'aprendida' LIMIT 1`)
      .get(normPattern) as { id: number } | undefined;

    let id: number;
    if (existing) {
      this.db
        .prepare(
          `UPDATE rules SET label = ?, category_id = ?, tx_type = ?, confidence = 0.98 WHERE id = ?`,
        )
        .run(label, cat.id, input.txType ?? null, existing.id);
      id = existing.id;
    } else {
      const res = this.db
        .prepare(
          `INSERT INTO rules (pattern, label, category_id, tx_type, force_review, confidence, note, source, hits)
           VALUES (?, ?, ?, ?, 0, 0.98, NULL, 'aprendida', 0)`,
        )
        .run(normPattern, label, cat.id, input.txType ?? null);
      id = Number(res.lastInsertRowid);
    }

    const created = this.listRules().find((r) => r.id === id);
    if (!created) throw new Error('Erro ao carregar regra criada.');
    return created;
  }

  removeRule(id: number): { ok: boolean } {
    this.db.prepare(`DELETE FROM rules WHERE id = ?`).run(id);
    return { ok: true };
  }

  // ==================== CLASSIFICATION & OWN-IDENTITY DETECTION ====================

  private detectOwnIdentityTransfer(
    profile: AppProfile,
    accountOwner: OwnerScope,
    amountCents: number,
    haystackRaw: string,
  ): TxType | null {
    const haystackNorm = normalizeText(haystackRaw);
    const haystackDigits = onlyDigits(haystackRaw);
    if (!haystackNorm && !haystackDigits) return null;

    const cpf = onlyDigits(profile.cpf);
    const cnpj = onlyDigits(profile.cnpj);
    const userNameNorm = normalizeText(profile.userName);
    const companyNameNorm = normalizeText(profile.companyName);
    const aliases = profile.ownNameAliases.map(normalizeText).filter((a) => a.length >= 4);

    const matchesPersonal =
      (cpf.length === 11 && haystackDigits.includes(cpf)) ||
      (userNameNorm.length >= 5 && matchPattern(userNameNorm, haystackNorm));

    const matchesCompany =
      (cnpj.length === 14 && haystackDigits.includes(cnpj)) ||
      (companyNameNorm.length >= 4 && matchPattern(companyNameNorm, haystackNorm));

    const matchesAlias = aliases.some((a) => matchPattern(a, haystackNorm));

    if (!matchesPersonal && !matchesCompany && !matchesAlias) {
      return null;
    }

    // PJ -> PF or PF <- PJ is Retirada / Pró-labore!
    if (accountOwner === 'pj' && amountCents < 0 && matchesPersonal && !matchesCompany) {
      return 'retirada_prolabore';
    }
    if (accountOwner === 'pessoal' && amountCents > 0 && matchesCompany && !matchesPersonal) {
      return 'retirada_prolabore';
    }

    return 'transferencia_interna';
  }

  private classifyCandidate(
    input: {
      accountOwner: OwnerScope;
      accountKind: AccountKind;
      amountCents: number;
      type?: TxType;
      category?: string | null;
      merchant?: string | null;
      counterparty?: string | null;
      description: string;
      origin: TxOrigin;
      confidence?: number;
    },
    incrementHits = false,
  ): ClassificationOutput {
    const haystack = `${input.merchant ?? ''} ${input.counterparty ?? ''} ${input.description}`.trim();
    const haystackNorm = normalizeText(haystack);

    let txType: TxType =
      input.type ??
      (input.amountCents > 0
        ? input.accountKind === 'cartao_credito'
          ? 'estorno'
          : 'receita'
        : 'despesa');

    // Own-identity detection if type was not explicitly locked to transfer/prolabore/fatura/estorno
    if (
      !input.type &&
      input.accountKind !== 'cartao_credito' &&
      (txType === 'despesa' || txType === 'receita')
    ) {
      const ownType = this.detectOwnIdentityTransfer(
        this.getProfile(),
        input.accountOwner,
        input.amountCents,
        haystack,
      );
      if (ownType) {
        txType = ownType;
      }
    }

    // Refund heuristic if positive on expense-like wording
    if (
      !input.type &&
      input.amountCents > 0 &&
      txType === 'receita' &&
      /\b(ESTORNO|REEMBOLSO|DEVOLUCAO|CASHBACK|CHARGEBACK)\b/.test(haystackNorm)
    ) {
      txType = 'estorno';
    }

    // Transfers and invoice payments don't need expense categories
    if (txType === 'transferencia_interna' || txType === 'pagamento_fatura') {
      return {
        type: txType,
        categoryId: null,
        categoryName: null,
        status: 'confirmado',
        reviewReason: null,
        aiConfidence: input.confidence ?? 1.0,
      };
    }

    // Retirada / Pró-labore automatically uses 'retirada-prolabore' category
    if (txType === 'retirada_prolabore') {
      const cat = this.resolveCategory(input.category || 'retirada-prolabore');
      return {
        type: 'retirada_prolabore',
        categoryId: cat?.id ?? null,
        categoryName: cat?.name ?? null,
        status: 'confirmado',
        reviewReason: null,
        aiConfidence: input.confidence ?? 1.0,
      };
    }

    // Explicit category provided
    if (input.category) {
      const cat = this.resolveCategory(input.category);
      if (cat) {
        const lowConf = input.confidence !== undefined && input.confidence < 0.7;
        return {
          type: txType,
          categoryId: cat.id,
          categoryName: cat.name,
          status: lowConf ? 'a_revisar' : 'confirmado',
          reviewReason: lowConf ? 'Confiança baixa na classificação automática' : null,
          aiConfidence: input.confidence ?? 1.0,
        };
      }
    }

    // Rule matching: learned > seed > heuristic
    const rules = this.db
      .prepare(
        `SELECT r.id, r.pattern, r.label, r.category_id, c.slug AS category_slug,
                c.name AS category_name, c.kind AS category_kind,
                r.tx_type, r.force_review, r.confidence, r.note, r.source, r.hits
         FROM rules r
         JOIN categories c ON c.id = r.category_id
         ORDER BY CASE r.source WHEN 'aprendida' THEN 0 WHEN 'seed' THEN 1 ELSE 2 END,
                  LENGTH(r.pattern) DESC, r.hits DESC, r.id DESC`,
      )
      .all() as unknown as RawRuleRow[];

    const expectedKind: CategoryKind = txType === 'receita' ? 'receita' : 'despesa';

    for (const rule of rules) {
      if (!rule.tx_type && rule.category_kind !== expectedKind && txType !== 'estorno') {
        continue;
      }
      if (matchPattern(rule.pattern, haystackNorm)) {
        if (incrementHits) {
          this.db.prepare(`UPDATE rules SET hits = hits + 1 WHERE id = ?`).run(rule.id);
        }
        const finalType = rule.tx_type ?? txType;
        const conf = input.confidence ?? Number(rule.confidence ?? 0.9);
        const needsReview = Boolean(rule.force_review) || conf < 0.7;
        return {
          type: finalType,
          categoryId: rule.category_id,
          categoryName: rule.category_name,
          status: needsReview ? 'a_revisar' : 'confirmado',
          reviewReason: needsReview ? rule.note || 'Revisar categoria sugerida' : null,
          aiConfidence: conf,
        };
      }
    }

    // Built-in lightweight heuristics
    if (txType === 'receita') {
      if (/\b(SALARIO|FOLHA|HOLERITE|ADIANTAMENTO SALARIAL)\b/.test(haystackNorm)) {
        const cat = this.resolveCategory('salario');
        if (cat) {
          return {
            type: 'receita',
            categoryId: cat.id,
            categoryName: cat.name,
            status: 'confirmado',
            reviewReason: null,
            aiConfidence: 0.85,
          };
        }
      }
      if (input.accountOwner === 'pj') {
        const cat = this.resolveCategory('receita-os');
        if (cat) {
          return {
            type: 'receita',
            categoryId: cat.id,
            categoryName: cat.name,
            status: 'a_revisar',
            reviewReason: 'Receita PJ sem origem identificada — confirmar categoria',
            aiConfidence: 0.65,
          };
        }
      }
    }

    if (
      txType === 'despesa' &&
      input.accountKind !== 'cartao_credito' &&
      /\b(PAGAMENTO\s+DE\s+FATURA|PAGAMENTO\s+FATURA|FATURA\s+CARTAO|FATURA\s+NUBANK|FATURA\s+ITAU|FATURA\s+INTER)\b/.test(
        haystackNorm,
      )
    ) {
      return {
        type: 'despesa',
        categoryId: null,
        categoryName: null,
        status: 'a_revisar',
        reviewReason: 'Parece pagamento de fatura de cartão — confirme ou vincule via Pagar fatura',
        aiConfidence: 0.5,
      };
    }

    return {
      type: txType,
      categoryId: null,
      categoryName: null,
      status: 'a_revisar',
      reviewReason: 'Categoria não identificada automaticamente',
      aiConfidence: input.confidence ?? 0.4,
    };
  }

  // ==================== TRANSACTIONS ====================

  private fetchTxViewsByIds(ids: number[]): TxView[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    const rows = this.db
      .prepare(`${TX_SELECT_SQL} WHERE t.id IN (${placeholders}) ORDER BY t.date DESC, t.id DESC`)
      .all(...ids) as unknown as RawTxJoinRow[];
    return rows.map(mapTxRow);
  }

  getTransaction(id: number): TxView | null {
    const row = this.db
      .prepare(`${TX_SELECT_SQL} WHERE t.id = ?`)
      .get(id) as unknown as RawTxJoinRow | undefined;
    return row ? mapTxRow(row) : null;
  }

  listTransactions(filter: TxFilterParams = {}): TxListResult {
    const where: string[] = [];
    const params: SQLInputValue[] = [];

    if (filter.scope && filter.scope !== 'all') {
      where.push(`a.owner = ?`);
      params.push(filter.scope);
    }
    if (filter.month && /^\d{4}-\d{2}$/.test(filter.month)) {
      const r = monthRange(filter.month);
      where.push(`t.date BETWEEN ? AND ?`);
      params.push(r.start, r.end);
    }
    if (filter.from) {
      where.push(`t.date >= ?`);
      params.push(filter.from);
    }
    if (filter.to) {
      where.push(`t.date <= ?`);
      params.push(filter.to);
    }
    if (filter.account) {
      const acc = this.getAccount(filter.account);
      if (acc) {
        where.push(`t.account_id = ?`);
        params.push(acc.id);
      } else {
        return { total: 0, sumCents: 0, items: [] };
      }
    }
    if (filter.category) {
      if (filter.category === 'sem-categoria' || filter.category === 'none') {
        where.push(`t.category_id IS NULL`);
      } else {
        const cat = this.resolveCategory(filter.category);
        if (cat) {
          where.push(`(t.category_id = ? OR c.parent_id = ?)`);
          params.push(cat.id, cat.id);
        } else {
          return { total: 0, sumCents: 0, items: [] };
        }
      }
    }
    if (filter.type) {
      where.push(`t.type = ?`);
      params.push(filter.type);
    }
    if (filter.status) {
      where.push(`t.status = ?`);
      params.push(filter.status);
    }
    if (filter.origin) {
      where.push(`t.origin = ?`);
      params.push(filter.origin);
    }
    if (filter.invoiceMonth) {
      where.push(`t.invoice_month = ?`);
      params.push(filter.invoiceMonth);
    }
    if (filter.onlyInstallments) {
      where.push(`t.installment_total IS NOT NULL AND t.installment_total >= 2`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const allMatchingRows = this.db
      .prepare(`${TX_SELECT_SQL} ${whereSql} ORDER BY t.date DESC, t.id DESC`)
      .all(...params) as unknown as RawTxJoinRow[];

    let filtered = allMatchingRows;
    if (filter.search && filter.search.trim()) {
      const needle = normalizeText(filter.search);
      const needleTokens = tokens(filter.search);
      filtered = allMatchingRows.filter((r) => {
        const hay = normalizeText(
          `${r.description} ${r.merchant ?? ''} ${r.counterparty ?? ''} ${r.notes ?? ''} ${r.category_name ?? ''} ${r.account_name}`,
        );
        if (!needle) return true;
        if (hay.includes(needle)) return true;
        return needleTokens.every((tok) => hay.includes(tok));
      });
    }

    const total = filtered.length;
    const sumCents = filtered.reduce((acc, r) => acc + Number(r.amount_cents), 0);
    const offset = Math.max(0, Math.trunc(filter.offset ?? 0));
    const limit = filter.limit != null && filter.limit > 0 ? Math.trunc(filter.limit) : filtered.length;
    const sliced = filtered.slice(offset, offset + limit);

    return {
      total,
      sumCents,
      items: sliced.map(mapTxRow),
    };
  }

  createTransaction(input: CreateTxInput): CreateTxResult {
    const account = this.getAccount(input.account);
    if (!account) {
      throw new Error(`Conta não encontrada: "${String(input.account)}".`);
    }

    let rawAmountCents: number;
    if (input.amountCents !== undefined && Number.isFinite(input.amountCents)) {
      rawAmountCents = Math.round(input.amountCents);
    } else if (input.amount !== undefined) {
      rawAmountCents = parseMoneyToCents(input.amount);
    } else {
      throw new Error('Valor do lançamento (amountCents ou amount) é obrigatório.');
    }
    if (rawAmountCents === 0) {
      throw new Error('O valor do lançamento não pode ser zero.');
    }

    const date = input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : todayIso();
    const origin: TxOrigin = input.origin ?? 'manual';
    const description =
      input.description?.trim() || input.merchant?.trim() || input.counterparty?.trim() || 'Lançamento';
    const merchant = input.merchant?.trim() || null;
    const counterparty = input.counterparty?.trim() || null;
    const notes = input.notes?.trim() || null;
    const extRef = input.externalRef?.trim() || null;

    const destAccount =
      input.destinationAccount != null && input.destinationAccount !== ''
        ? this.getAccount(input.destinationAccount)
        : null;
    if (input.destinationAccount != null && input.destinationAccount !== '' && !destAccount) {
      throw new Error(`Conta de destino não encontrada: "${String(input.destinationAccount)}".`);
    }

    // Resolve type & normalize sign
    let explicitType = input.type;
    if (!explicitType && destAccount) {
      explicitType =
        account.owner === 'pj' && destAccount.owner === 'pessoal'
          ? 'retirada_prolabore'
          : 'transferencia_interna';
    }

    let amountCents = rawAmountCents;
    if (explicitType === 'despesa' || explicitType === 'pagamento_fatura') {
      amountCents = -Math.abs(rawAmountCents);
    } else if (explicitType === 'receita' || explicitType === 'estorno') {
      amountCents = Math.abs(rawAmountCents);
    } else if (destAccount) {
      amountCents = -Math.abs(rawAmountCents);
    }

    const installmentsCount =
      account.kind === 'cartao_credito' &&
      input.installmentsCount != null &&
      Math.trunc(input.installmentsCount) >= 2
        ? Math.min(48, Math.trunc(input.installmentsCount))
        : 1;

    // 1. Idempotency by externalRef
    if (extRef) {
      const existingByRef = this.db
        .prepare(
          `SELECT id FROM transactions
           WHERE external_id = ? OR external_id = ?
           LIMIT 1`,
        )
        .get(extRef, `${extRef}:1/${installmentsCount}`) as { id: number } | undefined;
      if (existingByRef) {
        const tx = this.getTransaction(existingByRef.id)!;
        return {
          status: 'duplicado',
          message: 'Lançamento já registrado com a mesma referência externa.',
          transaction: tx,
          createdCount: 0,
        };
      }
    }

    // 2. ±2 day deduplication / statement match check (for non-installment single transactions)
    if (installmentsCount === 1 && !destAccount) {
      const windowDays = origin === 'manual' ? 1 : 2;
      const nearRows = this.db
        .prepare(
          `SELECT id, date, amount_cents, description, merchant, counterparty, origin, statement_matched, external_id
           FROM transactions
           WHERE account_id = ?
             AND amount_cents = ?
             AND date BETWEEN ? AND ?`,
        )
        .all(
          account.id,
          amountCents,
          addDays(date, -windowDays),
          addDays(date, windowDays),
        ) as unknown as Array<{
        id: number;
        date: string;
        amount_cents: number;
        description: string;
        merchant: string | null;
        counterparty: string | null;
        origin: TxOrigin;
        statement_matched: number;
        external_id: string | null;
      }>;

      const inputNorm = normalizeText(`${merchant ?? ''} ${description}`);
      for (const near of nearRows) {
        // Never collapse two records carrying distinct non-null external IDs (unless matching bank statement)
        if (
          extRef &&
          near.external_id &&
          extRef !== near.external_id &&
          near.origin !== 'extrato' &&
          near.statement_matched !== 1
        ) {
          continue;
        }
        const nearNorm = normalizeText(`${near.merchant ?? ''} ${near.description}`);
        const exactText = nearNorm === inputNorm;
        const tokA = new Set(tokens(inputNorm).filter((t) => t.length >= 3));
        const tokB = new Set(tokens(nearNorm).filter((t) => t.length >= 3));
        let shared = 0;
        for (const t of tokA) if (tokB.has(t)) shared++;
        const textSimilar =
          exactText ||
          (tokA.size > 0 && tokB.size > 0 && shared / Math.min(tokA.size, tokB.size) >= 0.5);

        if (near.origin === 'extrato' || near.statement_matched === 1) {
          if (textSimilar || (origin !== 'manual' && near.date === date)) {
            const tx = this.getTransaction(near.id)!;
            return {
              status: 'ja_no_extrato',
              message: 'Este lançamento já consta no extrato importado desta conta.',
              transaction: tx,
              createdCount: 0,
            };
          }
        } else if (origin !== 'manual' && near.date === date && textSimilar) {
          const tx = this.getTransaction(near.id)!;
          return {
            status: 'duplicado',
            message: 'Lançamento duplicado detectado na mesma data, conta e valor.',
            transaction: tx,
            createdCount: 0,
          };
        }
      }
    }

    // 3. Classify
    const classification = this.classifyCandidate(
      {
        accountOwner: account.owner,
        accountKind: account.kind,
        amountCents,
        type: explicitType,
        category: input.category,
        merchant,
        counterparty,
        description,
        origin,
        confidence: input.confidence,
      },
      true,
    );

    // 4. Paired transfer / Retirada Pró-labore when destinationAccount is provided
    if (
      destAccount &&
      (classification.type === 'transferencia_interna' ||
        classification.type === 'retirada_prolabore')
    ) {
      const transferGroup = `tr-${crypto.randomUUID().slice(0, 12)}`;
      const absAmt = Math.abs(amountCents);
      const isProlabore = classification.type === 'retirada_prolabore';
      const prolaboreCatId = isProlabore ? (this.resolveCategory('retirada-prolabore')?.id ?? null) : null;
      const srcDesc =
        input.description?.trim() ||
        (isProlabore
          ? `Retirada / Pró-labore → ${destAccount.name}`
          : `Transferência → ${destAccount.name}`);
      const dstDesc =
        input.description?.trim() ||
        (isProlabore
          ? `Retirada / Pró-labore ← ${account.name}`
          : `Transferência ← ${account.name}`);

      this.db.exec('BEGIN');
      try {
        const srcRes = this.db
          .prepare(
            `INSERT INTO transactions (
               account_id, date, time, amount_cents, currency, type, kind,
               category_id, merchant, counterparty, description, origin, status,
               review_reason, ai_confidence, statement_matched, transfer_group,
               notes, locked, external_id
             ) VALUES (?, ?, ?, ?, 'BRL', ?, 'transferencia', ?, ?, ?, ?, ?, 'confirmado',
                       NULL, 1.0, 0, ?, ?, 0, ?)`,
          )
          .run(
            account.id,
            date,
            input.time ?? null,
            -absAmt,
            classification.type,
            prolaboreCatId,
            merchant ?? destAccount.name,
            counterparty ?? destAccount.name,
            srcDesc,
            origin,
            transferGroup,
            notes,
            extRef,
          );
        const srcId = Number(srcRes.lastInsertRowid);

        const dstRes = this.db
          .prepare(
            `INSERT INTO transactions (
               account_id, date, time, amount_cents, currency, type, kind,
               category_id, merchant, counterparty, description, origin, status,
               review_reason, ai_confidence, statement_matched, transfer_group, transfer_peer_id,
               notes, locked, external_id
             ) VALUES (?, ?, ?, ?, 'BRL', ?, 'transferencia', ?, ?, ?, ?, ?, 'confirmado',
                       NULL, 1.0, 0, ?, ?, ?, 0, ?)`,
          )
          .run(
            destAccount.id,
            date,
            input.time ?? null,
            absAmt,
            classification.type,
            prolaboreCatId,
            merchant ?? account.name,
            counterparty ?? account.name,
            dstDesc,
            origin,
            transferGroup,
            srcId,
            notes,
            extRef ? `${extRef}:dest` : null,
          );
        const dstId = Number(dstRes.lastInsertRowid);

        this.db.prepare(`UPDATE transactions SET transfer_peer_id = ? WHERE id = ?`).run(dstId, srcId);
        this.db.exec('COMMIT');

        const srcTx = this.getTransaction(srcId)!;
        return {
          status: 'criado',
          message: isProlabore
            ? 'Retirada / Pró-labore registrada nas contas PJ e Pessoal.'
            : 'Transferência interna pareada registrada nas duas contas.',
          transaction: srcTx,
          createdCount: 2,
        };
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }

    // 5. Credit card Nx installments
    if (account.kind === 'cartao_credito' && installmentsCount >= 2) {
      const closingDay = normalizeClosingDay(account.closingDay);
      const dueDay = normalizeDueDay(account.dueDay);
      const baseInvoiceMonth =
        input.invoiceMonth && /^\d{4}-\d{2}$/.test(input.invoiceMonth)
          ? input.invoiceMonth
          : computeInvoiceMonth(date, closingDay, dueDay);

      const perInstallment = input.installmentAmountMode === 'per_installment';
      const partAmounts = perInstallment
        ? Array.from({ length: installmentsCount }, () => amountCents)
        : splitInstallments(amountCents, installmentsCount);

      const groupId = `inst-${crypto.randomUUID().slice(0, 12)}`;
      const purchaseDay = Number(date.slice(8, 10));
      const purchaseMonth = date.slice(0, 7);
      const createdIds: number[] = [];

      this.db.exec('BEGIN');
      try {
        const stmt = this.db.prepare(`
          INSERT INTO transactions (
            account_id, date, time, amount_cents, currency, type, kind,
            category_id, merchant, counterparty, description, origin, status,
            review_reason, ai_confidence, statement_matched, invoice_month,
            installment_group_id, installment_number, installment_total,
            notes, locked, external_id
          ) VALUES (?, ?, ?, ?, 'BRL', ?, 'credito', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0, ?)
        `);

        for (let i = 0; i < installmentsCount; i++) {
          const shiftedMonth = shiftMonth(purchaseMonth, i);
          const [sy, sm] = shiftedMonth.split('-').map(Number);
          const instDate = clampDayInMonth(sy, sm, purchaseDay);
          const invMonth = shiftMonth(baseInvoiceMonth, i);
          const instExtId = extRef ? `${extRef}:${i + 1}/${installmentsCount}` : null;

          const res = stmt.run(
            account.id,
            instDate,
            i === 0 ? (input.time ?? null) : null,
            partAmounts[i],
            classification.type,
            classification.categoryId,
            merchant,
            counterparty,
            description,
            i === 0 ? origin : 'parcelamento',
            classification.status,
            classification.reviewReason,
            classification.aiConfidence,
            invMonth,
            groupId,
            i + 1,
            installmentsCount,
            notes,
            instExtId,
          );
          createdIds.push(Number(res.lastInsertRowid));
        }

        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }

      const createdViews = createdIds
        .map((id) => this.getTransaction(id))
        .filter((t): t is TxView => t !== null);

      return {
        status: 'criado',
        message: `Compra parcelada registrada em ${installmentsCount}x.`,
        transaction: createdViews[0],
        createdCount: createdViews.length,
        installmentsCreated: createdViews,
      };
    }

    // 6. Standard single transaction (or 1x credit card purchase)
    let invoiceMonth: string | null = null;
    if (account.kind === 'cartao_credito') {
      const closingDay = normalizeClosingDay(account.closingDay);
      const dueDay = normalizeDueDay(account.dueDay);
      invoiceMonth =
        input.invoiceMonth && /^\d{4}-\d{2}$/.test(input.invoiceMonth)
          ? input.invoiceMonth
          : computeInvoiceMonth(date, closingDay, dueDay);
    }

    const res = this.db
      .prepare(
        `INSERT INTO transactions (
           account_id, date, time, amount_cents, currency, type, kind,
           category_id, merchant, counterparty, description, origin, status,
           review_reason, ai_confidence, statement_matched, invoice_month,
           notes, locked, external_id
         ) VALUES (?, ?, ?, ?, 'BRL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?)`,
      )
      .run(
        account.id,
        date,
        input.time ?? null,
        amountCents,
        classification.type,
        account.kind === 'cartao_credito' ? 'credito' : null,
        classification.categoryId,
        merchant,
        counterparty,
        description,
        origin,
        classification.status,
        classification.reviewReason,
        classification.aiConfidence,
        invoiceMonth,
        notes,
        extRef,
      );

    const tx = this.getTransaction(Number(res.lastInsertRowid))!;
    return {
      status: 'criado',
      message: 'Lançamento registrado com sucesso.',
      transaction: tx,
      createdCount: 1,
    };
  }

  updateTransaction(
    id: number,
    patch: UpdateTxInput,
  ): { transaction: TxView; learnedRule: { id: number; pattern: string } | null; appliedTo: number } {
    const existing = this.getTransaction(id);
    if (!existing) throw new Error(`Lançamento não encontrado (id=${id}).`);

    let accountId = existing.accountId;
    let targetAccount = this.getAccount(existing.accountId)!;
    if (patch.account !== undefined) {
      const resolved = this.getAccount(patch.account);
      if (!resolved) throw new Error(`Conta não encontrada: "${String(patch.account)}".`);
      accountId = resolved.id;
      targetAccount = resolved;
    }

    let categoryId: number | null = existing.category?.id ?? null;
    if (patch.category !== undefined) {
      if (patch.category === null || patch.category === '') {
        categoryId = null;
      } else {
        const cat = this.resolveCategory(patch.category);
        if (!cat) throw new Error(`Categoria não encontrada: "${patch.category}".`);
        categoryId = cat.id;
      }
    }

    const nextType = patch.type ?? existing.type;
    let nextAmountCents =
      patch.amountCents !== undefined ? Math.round(patch.amountCents) : existing.amountCents;
    if (nextType === 'despesa' && nextAmountCents > 0) nextAmountCents = -nextAmountCents;
    if ((nextType === 'receita' || nextType === 'estorno') && nextAmountCents < 0) {
      nextAmountCents = Math.abs(nextAmountCents);
    }

    const nextDate = patch.date ?? existing.date;
    let nextInvoiceMonth =
      patch.invoiceMonth !== undefined ? patch.invoiceMonth : existing.invoiceMonth;
    if (targetAccount.kind === 'cartao_credito' && !nextInvoiceMonth) {
      nextInvoiceMonth = computeInvoiceMonth(
        nextDate,
        normalizeClosingDay(targetAccount.closingDay),
        normalizeDueDay(targetAccount.dueDay),
      );
    }

    const nextStatus: TxStatus =
      patch.status ??
      (patch.category !== undefined || patch.type !== undefined ? 'confirmado' : existing.status);
    const nextReviewReason = nextStatus === 'confirmado' ? null : existing.reviewReason;
    const nextMerchant = patch.merchant !== undefined ? patch.merchant : existing.merchant;
    const nextCounterparty =
      patch.counterparty !== undefined ? patch.counterparty : existing.counterparty;
    const nextDescription =
      patch.description !== undefined ? patch.description ?? '' : existing.description;
    const nextNotes = patch.notes !== undefined ? patch.notes : existing.notes;

    this.db
      .prepare(
        `UPDATE transactions SET
           account_id = ?,
           date = ?,
           amount_cents = ?,
           type = ?,
           category_id = ?,
           merchant = ?,
           counterparty = ?,
           description = ?,
           notes = ?,
           status = ?,
           review_reason = ?,
           invoice_month = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(
        accountId,
        nextDate,
        nextAmountCents,
        nextType,
        categoryId,
        nextMerchant,
        nextCounterparty,
        nextDescription,
        nextNotes,
        nextStatus,
        nextReviewReason,
        nextInvoiceMonth,
        id,
      );

    let learnedRule: { id: number; pattern: string } | null = null;
    let appliedTo = 0;

    const rawPattern =
      patch.rulePattern?.trim() || nextMerchant?.trim() || nextCounterparty?.trim() || nextDescription;
    const toks = tokens(rawPattern);
    const derivedPattern = toks.slice(0, Math.min(3, toks.length)).join(' ');

    if (patch.learn && categoryId != null && derivedPattern.length >= 2) {
      const cat = this.listCategories().find((c) => c.id === categoryId);
      if (cat) {
        const rule = this.createRule({
          pattern: derivedPattern,
          label: prettyName(derivedPattern),
          category: cat.slug,
          txType: patch.type ?? null,
        });
        learnedRule = { id: rule.id, pattern: rule.pattern };
      }
    }

    if (patch.applyToSimilar && categoryId != null && derivedPattern.length >= 2) {
      const candidates = this.db
        .prepare(
          `SELECT id, merchant, counterparty, description, status
           FROM transactions
           WHERE id != ? AND type NOT IN ('transferencia_interna', 'pagamento_fatura')`,
        )
        .all(id) as unknown as Array<{
        id: number;
        merchant: string | null;
        counterparty: string | null;
        description: string;
        status: TxStatus;
      }>;

      const updateSimilar = this.db.prepare(
        `UPDATE transactions
         SET category_id = ?,
             status = 'confirmado',
             review_reason = NULL,
             updated_at = datetime('now')
         WHERE id = ?`,
      );

      for (const c of candidates) {
        const hay = `${c.merchant ?? ''} ${c.counterparty ?? ''} ${c.description}`;
        if (matchPattern(derivedPattern, hay)) {
          updateSimilar.run(categoryId, c.id);
          appliedTo++;
        }
      }
    }

    const updated = this.getTransaction(id)!;
    return { transaction: updated, learnedRule, appliedTo };
  }

  removeTransaction(id: number): { ok: boolean } {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(`UPDATE transactions SET transfer_peer_id = NULL WHERE transfer_peer_id = ?`)
        .run(id);
      this.db.prepare(`UPDATE transactions SET linked_id = NULL WHERE linked_id = ?`).run(id);
      this.db.prepare(`DELETE FROM transactions WHERE id = ?`).run(id);
      this.db.exec('COMMIT');
      return { ok: true };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  reviewQueue(scope: ViewScope = 'all', limit = 100): TxListResult {
    return this.listTransactions({ scope, status: 'a_revisar', limit });
  }

  // ==================== BILLS ====================

  listBills(scope: ViewScope, month: string): DashboardData['bills'] {
    const ownerParams: string[] = scope === 'all' ? ['pessoal', 'pj'] : [scope];
    const placeholders = ownerParams.map(() => '?').join(',');
    const [year, mo] = month.split('-').map(Number);
    const range = monthRange(month);
    const today = todayIso();

    const rows = this.db
      .prepare(
        `SELECT b.*,
                c.slug AS cat_slug, c.name AS cat_name,
                a.slug AS acc_slug, a.name AS acc_name, a.institution_slug AS acc_inst
         FROM bills b
         LEFT JOIN categories c ON c.id = b.category_id
         LEFT JOIN accounts a ON a.id = b.account_id
         WHERE b.owner IN (${placeholders})
         ORDER BY b.active DESC, COALESCE(b.due_day, 99) ASC, b.name ASC`,
      )
      .all(...ownerParams) as unknown as Array<{
      id: number;
      name: string;
      owner: OwnerScope;
      category_id: number | null;
      cat_slug: string | null;
      cat_name: string | null;
      account_id: number | null;
      acc_slug: string | null;
      acc_name: string | null;
      acc_inst: string | null;
      amount_cents: number | null;
      due_day: number | null;
      typical_day: number | null;
      active: number;
      notes: string | null;
    }>;

    // Transactions in month eligible as match candidates
    const monthTxs = this.db
      .prepare(
        `SELECT t.id, t.date, t.amount_cents, t.category_id, t.description, t.merchant, a.owner
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE t.date BETWEEN ? AND ?
           AND t.type = 'despesa'
           AND a.owner IN (${placeholders})
           AND t.id NOT IN (SELECT transaction_id FROM bill_occurrences WHERE transaction_id IS NOT NULL)`,
      )
      .all(range.start, range.end, ...ownerParams) as unknown as Array<{
      id: number;
      date: string;
      amount_cents: number;
      category_id: number | null;
      description: string;
      merchant: string | null;
      owner: OwnerScope;
    }>;

    const pending: BillView[] = [];
    const paid: BillView[] = [];
    const inactive: BillView[] = [];
    let totalCents = 0;
    let pendingCents = 0;
    let paidCentsTotal = 0;
    let withoutDueDay = 0;

    for (const r of rows) {
      const occ = this.db
        .prepare(
          `SELECT status, paid_cents, transaction_id
           FROM bill_occurrences
           WHERE bill_id = ? AND month = ?`,
        )
        .get(r.id, month) as
        | { status: 'pago' | 'pendente'; paid_cents: number | null; transaction_id: number | null }
        | undefined;

      const lastPay = this.db
        .prepare(
          `SELECT paid_date, paid_cents
           FROM bill_occurrences
           WHERE bill_id = ? AND status = 'pago' AND paid_date IS NOT NULL
           ORDER BY month DESC
           LIMIT 1`,
        )
        .get(r.id) as { paid_date: string; paid_cents: number | null } | undefined;

      const dueDate = r.due_day ? clampDayInMonth(year, mo, r.due_day) : null;
      const isPaid = occ?.status === 'pago';
      const status: 'pago' | 'pendente' | 'atrasado' = isPaid
        ? 'pago'
        : dueDate && dueDate < today
          ? 'atrasado'
          : 'pendente';

      let matchCandidate: BillView['matchCandidate'] = null;
      if (r.active && !isPaid) {
        const billNorm = normalizeText(r.name);
        const match = monthTxs.find((t) => {
          if (t.owner !== r.owner) return false;
          const absVal = Math.abs(t.amount_cents);
          const amtOk =
            r.amount_cents != null && r.amount_cents > 0
              ? Math.abs(absVal - r.amount_cents) <= Math.max(500, Math.round(r.amount_cents * 0.15))
              : false;
          const nameOk =
            matchPattern(billNorm, `${t.merchant ?? ''} ${t.description}`) ||
            (r.category_id != null && t.category_id === r.category_id && amtOk);
          return nameOk || (amtOk && r.category_id != null && t.category_id === r.category_id);
        });
        if (match) {
          matchCandidate = {
            id: match.id,
            date: match.date,
            amountCents: Math.abs(match.amount_cents),
            label: match.merchant || match.description,
          };
        }
      }

      const view: BillView = {
        id: r.id,
        name: r.name,
        owner: r.owner,
        category:
          r.category_id != null && r.cat_slug && r.cat_name
            ? { id: r.category_id, slug: r.cat_slug, name: r.cat_name }
            : null,
        account:
          r.account_id != null && r.acc_slug && r.acc_name
            ? {
                id: r.account_id,
                slug: r.acc_slug,
                name: r.acc_name,
                institutionSlug: r.acc_inst || 'outro',
              }
            : null,
        amountCents: r.amount_cents != null ? Number(r.amount_cents) : null,
        dueDay: r.due_day != null ? Number(r.due_day) : null,
        dueDate,
        typicalDay: r.typical_day != null ? Number(r.typical_day) : null,
        active: Boolean(r.active),
        status,
        paidCents: occ?.paid_cents != null ? Number(occ.paid_cents) : null,
        transactionId: occ?.transaction_id ?? null,
        lastPayment: lastPay
          ? { date: lastPay.paid_date, amountCents: Number(lastPay.paid_cents ?? r.amount_cents ?? 0) }
          : null,
        matchCandidate,
        notes: r.notes,
      };

      if (!view.active) {
        inactive.push(view);
      } else {
        if (view.dueDay == null) withoutDueDay++;
        const expectedAmt = Math.abs(view.amountCents ?? 0);
        const actualPaid = Math.abs(view.paidCents ?? expectedAmt);
        totalCents += expectedAmt;
        if (isPaid) {
          paid.push(view);
          paidCentsTotal += actualPaid;
        } else {
          pending.push(view);
          pendingCents += expectedAmt;
        }
      }
    }

    return {
      pending,
      paid,
      inactive,
      totalCents,
      pendingCents,
      paidCents: paidCentsTotal,
      withoutDueDay,
    };
  }

  private getBillById(id: number): BillView {
    const row = this.db.prepare(`SELECT owner FROM bills WHERE id = ?`).get(id) as
      | { owner: OwnerScope }
      | undefined;
    if (!row) throw new Error(`Conta fixa não encontrada (id=${id}).`);
    const list = this.listBills(row.owner, todayIso().slice(0, 7));
    const found = [...list.pending, ...list.paid, ...list.inactive].find((b) => b.id === id);
    if (!found) throw new Error(`Conta fixa não encontrada (id=${id}).`);
    return found;
  }

  createBill(input: BillInput): BillView {
    const name = input.name.trim();
    if (!name) throw new Error('Nome da conta fixa é obrigatório.');
    const cat = input.category ? this.resolveCategory(input.category) : null;
    const acc = input.account != null && input.account !== '' ? this.getAccount(input.account) : null;
    const res = this.db
      .prepare(
        `INSERT INTO bills (name, owner, category_id, account_id, amount_cents, due_day, active, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        name,
        input.owner === 'pj' ? 'pj' : 'pessoal',
        cat?.id ?? null,
        acc?.id ?? null,
        input.amountCents != null ? Math.abs(Math.round(input.amountCents)) : null,
        input.dueDay != null ? Math.max(1, Math.min(31, Math.trunc(input.dueDay))) : null,
        input.active === false ? 0 : 1,
        input.notes?.trim() || null,
      );
    return this.getBillById(Number(res.lastInsertRowid));
  }

  updateBill(id: number, patch: Partial<BillInput>): BillView {
    const cur = this.getBillById(id);
    const catId =
      patch.category !== undefined
        ? patch.category
          ? (this.resolveCategory(patch.category)?.id ?? null)
          : null
        : (cur.category?.id ?? null);
    const accId =
      patch.account !== undefined
        ? patch.account != null && patch.account !== ''
          ? (this.getAccount(patch.account)?.id ?? null)
          : null
        : (cur.account?.id ?? null);

    this.db
      .prepare(
        `UPDATE bills SET
           name = ?,
           owner = ?,
           category_id = ?,
           account_id = ?,
           amount_cents = ?,
           due_day = ?,
           active = ?,
           notes = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() || cur.name : cur.name,
        patch.owner ?? cur.owner,
        catId,
        accId,
        patch.amountCents !== undefined
          ? patch.amountCents != null
            ? Math.abs(Math.round(patch.amountCents))
            : null
          : cur.amountCents,
        patch.dueDay !== undefined
          ? patch.dueDay != null
            ? Math.max(1, Math.min(31, Math.trunc(patch.dueDay)))
            : null
          : cur.dueDay,
        patch.active !== undefined ? (patch.active ? 1 : 0) : cur.active ? 1 : 0,
        patch.notes !== undefined ? patch.notes?.trim() || null : cur.notes,
        id,
      );
    return this.getBillById(id);
  }

  payBill(
    id: number,
    payload: { month: string; status: 'pago' | 'pendente'; transactionId?: number | null },
  ): { ok: boolean } {
    const bill = this.db
      .prepare(`SELECT id, amount_cents FROM bills WHERE id = ?`)
      .get(id) as { id: number; amount_cents: number | null } | undefined;
    if (!bill) throw new Error(`Conta fixa não encontrada (id=${id}).`);

    let paidCents: number | null = bill.amount_cents;
    let paidDate: string | null = payload.status === 'pago' ? todayIso() : null;
    const txId = payload.transactionId ?? null;

    if (txId != null) {
      const tx = this.getTransaction(txId);
      if (tx) {
        paidCents = Math.abs(tx.amountCents);
        paidDate = tx.date;
      }
    }

    this.db
      .prepare(
        `INSERT INTO bill_occurrences (bill_id, month, status, paid_cents, paid_date, transaction_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(bill_id, month) DO UPDATE SET
           status = excluded.status,
           paid_cents = excluded.paid_cents,
           paid_date = excluded.paid_date,
           transaction_id = excluded.transaction_id,
           updated_at = datetime('now')`,
      )
      .run(
        id,
        payload.month,
        payload.status,
        payload.status === 'pago' ? paidCents : null,
        paidDate,
        payload.status === 'pago' ? txId : null,
      );

    return { ok: true };
  }

  removeBill(id: number): { ok: boolean } {
    this.db.prepare(`DELETE FROM bills WHERE id = ?`).run(id);
    return { ok: true };
  }

  // ==================== BUDGETS ====================

  upsertBudget(input: {
    owner: OwnerScope;
    month: string;
    category: string;
    limitCents: number;
    applyDefault?: boolean;
  }): { ok: boolean } {
    const cat = this.resolveCategory(input.category);
    if (!cat) throw new Error(`Categoria não encontrada: "${input.category}".`);
    const limitCents = Math.max(0, Math.round(input.limitCents));
    const owner: OwnerScope = input.owner === 'pj' ? 'pj' : 'pessoal';

    const stmt = this.db.prepare(`
      INSERT INTO budgets (owner, month, category_id, limit_cents, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(owner, month, category_id) DO UPDATE SET
        limit_cents = excluded.limit_cents,
        updated_at = datetime('now')
    `);

    stmt.run(owner, input.month, cat.id, limitCents);
    if (input.applyDefault) {
      stmt.run(owner, 'default', cat.id, limitCents);
    }
    return { ok: true };
  }

  removeBudget(id: number): { ok: boolean } {
    this.db.prepare(`DELETE FROM budgets WHERE id = ?`).run(id);
    return { ok: true };
  }

  // ==================== GOALS ====================

  private mapGoalRow(r: {
    id: number;
    name: string;
    owner: OwnerScope;
    kind: GoalView['kind'];
    target_cents: number;
    saved_cents: number;
    deadline: string | null;
    notes: string | null;
  }): GoalView {
    const targetCents = Math.max(0, Number(r.target_cents) || 0);
    const savedCents = Math.max(0, Number(r.saved_cents) || 0);
    const remainingCents = Math.max(0, targetCents - savedCents);
    const progressPct =
      targetCents > 0 ? Math.min(100, Math.round((savedCents / targetCents) * 1000) / 10) : 0;

    let monthsLeft: number | null = null;
    let monthlyNeededCents = remainingCents;
    if (r.deadline && /^\d{4}-\d{2}-\d{2}$/.test(r.deadline)) {
      const days = daysBetween(todayIso(), r.deadline);
      monthsLeft = days <= 0 ? 0 : Math.max(1, Math.ceil(days / 30));
      monthlyNeededCents = monthsLeft > 0 ? Math.ceil(remainingCents / monthsLeft) : remainingCents;
    }

    return {
      id: r.id,
      name: r.name,
      owner: r.owner,
      kind: r.kind,
      targetCents,
      savedCents,
      remainingCents,
      progressPct,
      deadline: r.deadline,
      monthsLeft,
      monthlyNeededCents,
      notes: r.notes,
    };
  }

  listGoals(scope: ViewScope = 'all'): GoalView[] {
    const params: SQLInputValue[] = [];
    const whereSql = scope === 'all' ? '' : 'WHERE owner = ?';
    if (scope !== 'all') params.push(scope);

    const rows = this.db
      .prepare(`SELECT * FROM goals ${whereSql} ORDER BY deadline IS NULL, deadline ASC, id ASC`)
      .all(...params) as unknown as Array<{
      id: number;
      name: string;
      owner: OwnerScope;
      kind: GoalView['kind'];
      target_cents: number;
      saved_cents: number;
      deadline: string | null;
      notes: string | null;
    }>;

    return rows.map((r) => this.mapGoalRow(r));
  }

  createGoal(input: GoalInput): GoalView {
    const name = input.name.trim();
    if (!name) throw new Error('Nome da meta é obrigatório.');
    const targetCents = Math.max(0, Math.round(input.targetCents));
    const savedCents = Math.max(0, Math.round(input.savedCents ?? 0));
    const res = this.db
      .prepare(
        `INSERT INTO goals (name, owner, kind, target_cents, saved_cents, deadline, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        name,
        input.owner === 'pj' ? 'pj' : 'pessoal',
        input.kind ?? 'pessoal',
        targetCents,
        savedCents,
        input.deadline?.trim() || null,
        input.notes?.trim() || null,
      );
    const created = this.listGoals('all').find((g) => g.id === Number(res.lastInsertRowid));
    if (!created) throw new Error('Erro ao carregar meta criada.');
    return created;
  }

  updateGoal(id: number, patch: Partial<GoalInput>): GoalView {
    const cur = this.listGoals('all').find((g) => g.id === id);
    if (!cur) throw new Error(`Meta não encontrada (id=${id}).`);

    let nextSaved =
      patch.savedCents !== undefined ? Math.max(0, Math.round(patch.savedCents)) : cur.savedCents;
    if (patch.addSavedCents !== undefined && Number.isFinite(patch.addSavedCents)) {
      nextSaved = Math.max(0, nextSaved + Math.round(patch.addSavedCents));
    }

    this.db
      .prepare(
        `UPDATE goals SET
           name = ?,
           owner = ?,
           kind = ?,
           target_cents = ?,
           saved_cents = ?,
           deadline = ?,
           notes = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() || cur.name : cur.name,
        patch.owner ?? cur.owner,
        patch.kind ?? cur.kind,
        patch.targetCents !== undefined ? Math.max(0, Math.round(patch.targetCents)) : cur.targetCents,
        nextSaved,
        patch.deadline !== undefined ? patch.deadline?.trim() || null : cur.deadline,
        patch.notes !== undefined ? patch.notes?.trim() || null : cur.notes,
        id,
      );

    const updated = this.listGoals('all').find((g) => g.id === id);
    if (!updated) throw new Error('Meta não encontrada após atualização.');
    return updated;
  }

  removeGoal(id: number): { ok: boolean } {
    this.db.prepare(`DELETE FROM goals WHERE id = ?`).run(id);
    return { ok: true };
  }

  // ==================== LOANS ====================

  private mapLoanRow(r: {
    id: number;
    name: string;
    lender: string;
    owner: OwnerScope;
    principal_cents: number;
    total_cents: number;
    monthly_cents: number;
    months: number;
    paid_months: number;
    first_due_date: string;
    settled: number;
    settled_date: string | null;
    notes: string | null;
  }): LoanView {
    const settled = Boolean(r.settled) || r.paid_months >= r.months;
    const totalCents = Math.max(0, Number(r.total_cents) || 0);
    const monthlyCents = Math.max(0, Number(r.monthly_cents) || 0);
    const paidMonths = Math.max(0, Math.min(r.months, Number(r.paid_months) || 0));
    const remainingCents = settled ? 0 : Math.max(0, totalCents - paidMonths * monthlyCents);

    return {
      id: r.id,
      name: r.name,
      lender: r.lender,
      owner: r.owner,
      principalCents: Math.max(0, Number(r.principal_cents) || 0),
      totalCents,
      monthlyCents,
      months: Math.max(1, Number(r.months) || 1),
      paidMonths,
      remainingCents,
      firstDueDate: r.first_due_date,
      settled,
      settledDate: r.settled_date,
      notes: r.notes,
    };
  }

  listLoans(scope: ViewScope = 'all'): LoanView[] {
    const params: SQLInputValue[] = [];
    const whereSql = scope === 'all' ? '' : 'WHERE owner = ?';
    if (scope !== 'all') params.push(scope);

    const rows = this.db
      .prepare(`SELECT * FROM loans ${whereSql} ORDER BY settled ASC, first_due_date ASC, id ASC`)
      .all(...params) as unknown as Array<{
      id: number;
      name: string;
      lender: string;
      owner: OwnerScope;
      principal_cents: number;
      total_cents: number;
      monthly_cents: number;
      months: number;
      paid_months: number;
      first_due_date: string;
      settled: number;
      settled_date: string | null;
      notes: string | null;
    }>;

    return rows.map((r) => this.mapLoanRow(r));
  }

  createLoan(input: LoanInput): LoanView {
    const name = input.name.trim();
    if (!name) throw new Error('Nome do empréstimo é obrigatório.');
    const months = Math.max(1, Math.trunc(input.months));
    const paidMonths = Math.max(0, Math.min(months, Math.trunc(input.paidMonths ?? 0)));
    const settled = paidMonths >= months ? 1 : 0;

    const res = this.db
      .prepare(
        `INSERT INTO loans (
           name, lender, owner, principal_cents, total_cents, monthly_cents,
           months, paid_months, first_due_date, settled, settled_date, notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        name,
        input.lender.trim(),
        input.owner === 'pj' ? 'pj' : 'pessoal',
        Math.max(0, Math.round(input.principalCents)),
        Math.max(0, Math.round(input.totalCents)),
        Math.max(0, Math.round(input.monthlyCents)),
        months,
        paidMonths,
        input.firstDueDate,
        settled,
        settled ? todayIso() : null,
        input.notes?.trim() || null,
      );

    const created = this.listLoans('all').find((l) => l.id === Number(res.lastInsertRowid));
    if (!created) throw new Error('Erro ao carregar empréstimo criado.');
    return created;
  }

  updateLoan(
    id: number,
    patch: Partial<LoanInput> & { settled?: boolean; settledDate?: string | null },
  ): LoanView {
    const cur = this.listLoans('all').find((l) => l.id === id);
    if (!cur) throw new Error(`Empréstimo não encontrado (id=${id}).`);

    const months = patch.months !== undefined ? Math.max(1, Math.trunc(patch.months)) : cur.months;
    let paidMonths =
      patch.paidMonths !== undefined
        ? Math.max(0, Math.min(months, Math.trunc(patch.paidMonths)))
        : cur.paidMonths;
    const settled =
      patch.settled !== undefined ? patch.settled : paidMonths >= months ? true : cur.settled;
    if (settled && patch.settled === true && paidMonths < months) {
      paidMonths = months;
    }
    const settledDate =
      patch.settledDate !== undefined
        ? patch.settledDate
        : settled
          ? cur.settledDate || todayIso()
          : null;

    this.db
      .prepare(
        `UPDATE loans SET
           name = ?,
           lender = ?,
           owner = ?,
           principal_cents = ?,
           total_cents = ?,
           monthly_cents = ?,
           months = ?,
           paid_months = ?,
           first_due_date = ?,
           settled = ?,
           settled_date = ?,
           notes = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() || cur.name : cur.name,
        patch.lender !== undefined ? patch.lender.trim() : cur.lender,
        patch.owner ?? cur.owner,
        patch.principalCents !== undefined
          ? Math.max(0, Math.round(patch.principalCents))
          : cur.principalCents,
        patch.totalCents !== undefined ? Math.max(0, Math.round(patch.totalCents)) : cur.totalCents,
        patch.monthlyCents !== undefined
          ? Math.max(0, Math.round(patch.monthlyCents))
          : cur.monthlyCents,
        months,
        paidMonths,
        patch.firstDueDate ?? cur.firstDueDate,
        settled ? 1 : 0,
        settledDate,
        patch.notes !== undefined ? patch.notes?.trim() || null : cur.notes,
        id,
      );

    const updated = this.listLoans('all').find((l) => l.id === id);
    if (!updated) throw new Error('Empréstimo não encontrado após atualização.');
    return updated;
  }

  removeLoan(id: number): { ok: boolean } {
    this.db.prepare(`DELETE FROM loans WHERE id = ?`).run(id);
    return { ok: true };
  }

  // ==================== SIMULATION & INSIGHTS ====================

  runPurchaseSimulation(input: PurchaseSimulationInput): PurchaseSimulationResult {
    return runPurchaseSimulationQuery(this.db, input, todayIso());
  }

  dismissInsight(id: number, status: 'aceito' | 'ignorado'): { ok: boolean } {
    this.db
      .prepare(`UPDATE insights SET status = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(status, id);
    return { ok: true };
  }

  // ==================== IMPORTS ====================

  private getImportHost(): ImportHost {
    return {
      db: this.db,
      getProfile: () => this.getProfile(),
      resolveAccount: (ref: string | number): ImportResolvedAccount | null => {
        const acc = this.getAccount(ref);
        if (!acc) return null;
        return {
          id: acc.id,
          slug: acc.slug,
          name: acc.name,
          kind: acc.kind,
          owner: acc.owner,
          closingDay: normalizeClosingDay(acc.closingDay),
          dueDay: normalizeDueDay(acc.dueDay),
        };
      },
      classifyCandidate: (inp) => this.classifyCandidate(inp, false),
      reconcile: () => this.reconcile(),
    };
  }

  previewImportFile(payload: {
    fileName: string;
    contentBase64: string;
    accountSlug: string;
  }): ImportResultView {
    return importStatementFile(this.getImportHost(), payload, false);
  }

  commitImportFile(payload: {
    fileName: string;
    contentBase64: string;
    accountSlug: string;
  }): ImportResultView {
    return importStatementFile(this.getImportHost(), payload, true);
  }

  previewImportAiJson(payload: {
    jsonText: string;
    defaultAccountSlug?: string;
  }): ImportResultView {
    return importAiJsonBatch(this.getImportHost(), payload, false);
  }

  commitImportAiJson(payload: {
    jsonText: string;
    defaultAccountSlug?: string;
  }): ImportResultView {
    return importAiJsonBatch(this.getImportHost(), payload, true);
  }

  // ==================== RECONCILE ====================

  reconcile(): { transfersPaired: number; refundsLinked: number } {
    let transfersPaired = 0;
    let refundsLinked = 0;

    // 1. Pair unlinked transfer / pro-labore legs across accounts within ±2 days
    const unlinkedOut = this.db
      .prepare(
        `SELECT t.id, t.account_id, t.date, t.amount_cents, t.type, a.owner
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE t.transfer_peer_id IS NULL
           AND t.amount_cents < 0
           AND t.type IN ('transferencia_interna', 'retirada_prolabore')
         ORDER BY t.date ASC, t.id ASC`,
      )
      .all() as unknown as Array<{
      id: number;
      account_id: number;
      date: string;
      amount_cents: number;
      type: TxType;
      owner: OwnerScope;
    }>;

    const prolaboreCatId = this.resolveCategory('retirada-prolabore')?.id ?? null;
    const usedIds = new Set<number>();

    for (const outTx of unlinkedOut) {
      if (usedIds.has(outTx.id)) continue;
      const peer = this.db
        .prepare(
          `SELECT t.id, t.account_id, t.date, a.owner
           FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           WHERE t.transfer_peer_id IS NULL
             AND t.account_id != ?
             AND t.amount_cents = ?
             AND t.date BETWEEN ? AND ?
             AND t.type IN ('transferencia_interna', 'retirada_prolabore', 'receita')
           ORDER BY ABS(julianday(t.date) - julianday(?)) ASC
           LIMIT 1`,
        )
        .get(
          outTx.account_id,
          Math.abs(outTx.amount_cents),
          addDays(outTx.date, -2),
          addDays(outTx.date, 2),
          outTx.date,
        ) as { id: number; account_id: number; date: string; owner: OwnerScope } | undefined;

      if (!peer || usedIds.has(peer.id)) continue;

      const pairType: TxType =
        outTx.owner === 'pj' && peer.owner === 'pessoal'
          ? 'retirada_prolabore'
          : 'transferencia_interna';
      const catId = pairType === 'retirada_prolabore' ? prolaboreCatId : null;
      const groupId = `tr-${crypto.randomUUID().slice(0, 12)}`;

      this.db
        .prepare(
          `UPDATE transactions
           SET type = ?, category_id = ?, transfer_group = ?, transfer_peer_id = ?,
               status = 'confirmado', review_reason = NULL, updated_at = datetime('now')
           WHERE id = ?`,
        )
        .run(pairType, catId, groupId, peer.id, outTx.id);

      this.db
        .prepare(
          `UPDATE transactions
           SET type = ?, category_id = ?, transfer_group = ?, transfer_peer_id = ?,
               status = 'confirmado', review_reason = NULL, updated_at = datetime('now')
           WHERE id = ?`,
        )
        .run(pairType, catId, groupId, outTx.id, peer.id);

      usedIds.add(outTx.id);
      usedIds.add(peer.id);
      transfersPaired++;
    }

    // 1b. Also pair unlinked positive transfer / pro-labore legs against matching outgoing debits
    const unlinkedIn = this.db
      .prepare(
        `SELECT t.id, t.account_id, t.date, t.amount_cents, t.type, a.owner
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE t.transfer_peer_id IS NULL
           AND t.amount_cents > 0
           AND t.type IN ('transferencia_interna', 'retirada_prolabore')
         ORDER BY t.date ASC, t.id ASC`,
      )
      .all() as unknown as Array<{
      id: number;
      account_id: number;
      date: string;
      amount_cents: number;
      type: TxType;
      owner: OwnerScope;
    }>;

    for (const inTx of unlinkedIn) {
      if (usedIds.has(inTx.id)) continue;
      const peer = this.db
        .prepare(
          `SELECT t.id, t.account_id, t.date, a.owner
           FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           WHERE t.transfer_peer_id IS NULL
             AND t.account_id != ?
             AND t.amount_cents = ?
             AND t.date BETWEEN ? AND ?
             AND t.type IN ('transferencia_interna', 'retirada_prolabore', 'despesa')
           ORDER BY ABS(julianday(t.date) - julianday(?)) ASC
           LIMIT 1`,
        )
        .get(
          inTx.account_id,
          -Math.abs(inTx.amount_cents),
          addDays(inTx.date, -2),
          addDays(inTx.date, 2),
          inTx.date,
        ) as { id: number; account_id: number; date: string; owner: OwnerScope } | undefined;

      if (!peer || usedIds.has(peer.id)) continue;

      const pairType: TxType =
        peer.owner === 'pj' && inTx.owner === 'pessoal'
          ? 'retirada_prolabore'
          : 'transferencia_interna';
      const catId = pairType === 'retirada_prolabore' ? prolaboreCatId : null;
      const groupId = `tr-${crypto.randomUUID().slice(0, 12)}`;

      this.db
        .prepare(
          `UPDATE transactions
           SET type = ?, category_id = ?, transfer_group = ?, transfer_peer_id = ?,
               status = 'confirmado', review_reason = NULL, updated_at = datetime('now')
           WHERE id = ?`,
        )
        .run(pairType, catId, groupId, peer.id, inTx.id);

      this.db
        .prepare(
          `UPDATE transactions
           SET type = ?, category_id = ?, transfer_group = ?, transfer_peer_id = ?,
               status = 'confirmado', review_reason = NULL, updated_at = datetime('now')
           WHERE id = ?`,
        )
        .run(pairType, catId, groupId, inTx.id, peer.id);

      usedIds.add(inTx.id);
      usedIds.add(peer.id);
      transfersPaired++;
    }

    // 2. Link unlinked refunds ('estorno') to original expenses within 45 days on same account
    const unlinkedRefunds = this.db
      .prepare(
        `SELECT id, account_id, date, amount_cents, merchant, description
         FROM transactions
         WHERE type = 'estorno' AND linked_id IS NULL AND amount_cents > 0`,
      )
      .all() as unknown as Array<{
      id: number;
      account_id: number;
      date: string;
      amount_cents: number;
      merchant: string | null;
      description: string;
    }>;

    for (const ref of unlinkedRefunds) {
      const orig = this.db
        .prepare(
          `SELECT id, category_id, merchant, description
           FROM transactions
           WHERE account_id = ?
             AND type = 'despesa'
             AND amount_cents = ?
             AND date BETWEEN ? AND ?
           ORDER BY date DESC
           LIMIT 1`,
        )
        .get(ref.account_id, -Math.abs(ref.amount_cents), addDays(ref.date, -45), ref.date) as
        | { id: number; category_id: number | null; merchant: string | null; description: string }
        | undefined;

      if (orig) {
        this.db
          .prepare(
            `UPDATE transactions
             SET linked_id = ?,
                 category_id = COALESCE(category_id, ?),
                 status = 'confirmado',
                 review_reason = NULL,
                 updated_at = datetime('now')
             WHERE id = ?`,
          )
          .run(orig.id, orig.category_id, ref.id);
        refundsLinked++;
      }
    }

    return { transfersPaired, refundsLinked };
  }

  // ==================== DASHBOARD ====================

  getDashboardData(params: {
    scope: ViewScope;
    month: string;
    codex: CodexIntegrationInfo;
  }): DashboardData {
    const { scope, month, codex } = params;
    const asOf = todayIso();
    const profile = this.getProfile();
    const range = monthRange(month);

    const allActiveAccounts = this.listAccounts('all', false);
    const scopedAccounts =
      scope === 'all' ? allActiveAccounts : allActiveAccounts.filter((a) => a.owner === scope);

    // Cash balances STRICTLY exclude credit cards and restricted/benefits accounts
    const personalCashCents = allActiveAccounts
      .filter((a) => a.owner === 'pessoal' && a.kind !== 'cartao_credito' && !a.restricted)
      .reduce((s, a) => s + a.balanceCents, 0);

    const businessCashCents = allActiveAccounts
      .filter((a) => a.owner === 'pj' && a.kind !== 'cartao_credito' && !a.restricted)
      .reduce((s, a) => s + a.balanceCents, 0);

    const cashBalanceCents =
      scope === 'pessoal'
        ? personalCashCents
        : scope === 'pj'
          ? businessCashCents
          : personalCashCents + businessCashCents;

    const benefitsAccounts = scopedAccounts.filter((a) => a.restricted || a.kind === 'beneficios');
    const benefitsBalanceCents = benefitsAccounts.reduce((s, a) => s + a.balanceCents, 0);
    const hasBenefitsAccount = benefitsAccounts.length > 0;

    const creditCards = this.listCreditCards(scope, asOf);
    const creditLimitTotalCents = creditCards.reduce((s, c) => s + c.limitTotalCents, 0);
    const creditLimitUsedCents = creditCards.reduce((s, c) => s + c.limitUsedCents, 0);
    const creditLimitAvailableCents = creditCards.reduce((s, c) => s + c.limitAvailableCents, 0);
    const openInvoicesTotalCents = creditCards.reduce(
      (s, c) =>
        s +
        c.currentInvoice.remainingCents +
        c.closedUnpaidInvoices.reduce((is, inv) => is + inv.remainingCents, 0),
      0,
    );

    const flow = computeFlowForRange(this.db, scope, range.start, range.end);
    const pjFlow = computeFlowForRange(this.db, 'pj', range.start, range.end);

    const businessOverview: DashboardData['businessOverview'] = {
      revenueMonthCents: pjFlow.incomeCents,
      expensesMonthCents: pjFlow.expenseCents,
      operatingProfitCents: pjFlow.incomeCents - pjFlow.expenseCents,
      withdrawalsMonthCents: pjFlow.withdrawalsCents,
      retainedCashMonthCents: pjFlow.incomeCents - pjFlow.expenseCents - pjFlow.withdrawalsCents,
    };

    const bills = this.listBills(scope, month);
    const budgets = computeBudgets(this.db, scope, month);
    const goals = this.listGoals(scope);
    const loans = this.listLoans(scope);
    const transactions = this.listTransactions({ scope, month, limit: 500 });
    const review = this.reviewQueue(scope, 200);
    const rules = this.listRules();
    const categories = this.listCategories();

    const balanceSeries = computeBalanceSeries(this.db, scope, month, asOf);
    const spendingPace = computeSpendingPace(this.db, scope, month, asOf);
    const monthlyTrend = computeMonthlyTrend(this.db, scope, month, asOf);
    const categoriesComparison = computeCategoriesComparison(this.db, scope, month, asOf);

    const monthPlan = computeMonthPlan(this.db, {
      scope,
      month,
      asOf,
      cashBalanceCents,
      monthIncomeCents: flow.incomeCents,
      monthExpenseCents: flow.expenseCents,
      bills,
      budgets,
      loans,
      creditCards,
    });

    const mismatches = computeStatementMismatches(this.db, scopedAccounts);
    const insights = refreshAndListInsights(this.db, {
      scope,
      month,
      creditCards,
      bills,
      budgets,
      spendingPace,
      businessOverview,
      reviewCount: review.total,
    });

    return {
      profile,
      scope,
      month,
      asOf,
      summary: {
        cashBalanceCents,
        personalCashCents,
        businessCashCents,
        benefitsBalanceCents,
        hasBenefitsAccount,
        creditLimitTotalCents,
        creditLimitUsedCents,
        creditLimitAvailableCents,
        openInvoicesTotalCents,
        monthIncomeCents: flow.incomeCents,
        monthExpenseCents: flow.expenseCents,
        monthWithdrawalsCents: flow.withdrawalsCents,
        monthNetCents: flow.netCents,
        reviewCount: review.total,
        accounts: scopedAccounts,
        creditCards,
      },
      businessOverview,
      balanceSeries,
      spendingPace,
      monthlyTrend,
      categoriesComparison,
      monthPlan,
      bills,
      budgets,
      goals,
      loans,
      transactions,
      review,
      rules,
      categories,
      insights,
      mismatches,
      codex,
    };
  }

  // ==================== EXPORT CSV ====================

  exportCsv(filter: TxFilterParams = {}): string {
    const result = this.listTransactions({ ...filter, limit: undefined, offset: 0 });
    const esc = (val: string | null | undefined): string => {
      const s = String(val ?? '');
      if (/[;"\r\n]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const headers = [
      'Data',
      'Hora',
      'Conta',
      'Escopo',
      'Tipo',
      'Categoria',
      'Estabelecimento',
      'Descrição',
      'Valor (R$)',
      'Parcela',
      'Fatura',
      'Status',
      'Origem',
      'Observações',
    ];

    const lines: string[] = [headers.join(';')];
    for (const tx of result.items) {
      const amountBrl = (tx.amountCents / 100).toFixed(2).replace('.', ',');
      const parcela =
        tx.installmentNumber && tx.installmentTotal
          ? `${tx.installmentNumber}/${tx.installmentTotal}`
          : '';
      lines.push(
        [
          esc(tx.date),
          esc(tx.time ?? ''),
          esc(tx.account.name),
          esc(tx.account.owner === 'pj' ? 'Empresarial' : 'Pessoal'),
          esc(tx.type),
          esc(tx.category?.name ?? ''),
          esc(tx.merchant ?? ''),
          esc(tx.description),
          esc(amountBrl),
          esc(parcela),
          esc(tx.invoiceMonth ?? ''),
          esc(tx.status),
          esc(tx.origin),
          esc(tx.notes ?? ''),
        ].join(';'),
      );
    }

    return `\uFEFF${lines.join('\r\n')}\r\n`;
  }
}

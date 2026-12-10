import type { DatabaseSync } from 'node:sqlite';

export const SCHEMA_VERSION = 1;

export function applyPragmas(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      institution_slug TEXT NOT NULL DEFAULT 'outro',
      kind TEXT NOT NULL DEFAULT 'conta_corrente',
      owner TEXT NOT NULL DEFAULT 'pessoal',
      restricted INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'BRL',
      opening_balance_cents INTEGER NOT NULL DEFAULT 0,
      opening_date TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      sort INTEGER NOT NULL DEFAULT 100,
      notes TEXT,
      credit_limit_cents INTEGER,
      closing_day INTEGER,
      due_day INTEGER,
      card_brand TEXT,
      last_four TEXT,
      payment_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      kind TEXT NOT NULL DEFAULT 'despesa',
      scope TEXT NOT NULL DEFAULT 'ambos',
      icon TEXT NOT NULL DEFAULT 'help',
      color TEXT NOT NULL DEFAULT '#6b7280',
      sort INTEGER NOT NULL DEFAULT 100
    );

    CREATE TABLE IF NOT EXISTS imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_name TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      format TEXT NOT NULL,
      account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      period_start TEXT,
      period_end TEXT,
      rows_count INTEGER NOT NULL DEFAULT 0,
      inserted_count INTEGER NOT NULL DEFAULT 0,
      duplicates_count INTEGER NOT NULL DEFAULT 0,
      matched_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      date TEXT NOT NULL,
      time TEXT,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'BRL',
      type TEXT NOT NULL DEFAULT 'despesa',
      kind TEXT,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      merchant TEXT,
      counterparty TEXT,
      description TEXT NOT NULL DEFAULT '',
      origin TEXT NOT NULL DEFAULT 'manual',
      status TEXT NOT NULL DEFAULT 'confirmado',
      review_reason TEXT,
      ai_confidence REAL,
      statement_matched INTEGER NOT NULL DEFAULT 0,
      transfer_group TEXT,
      transfer_peer_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
      linked_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
      invoice_month TEXT,
      installment_group_id TEXT,
      installment_number INTEGER,
      installment_total INTEGER,
      notes TEXT,
      locked INTEGER NOT NULL DEFAULT 0,
      external_id TEXT,
      import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS card_invoice_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      payment_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      bank_transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      invoice_month TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      date TEXT NOT NULL,
      notes TEXT,
      external_ref TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pattern TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      tx_type TEXT,
      force_review INTEGER NOT NULL DEFAULT 0,
      confidence REAL NOT NULL DEFAULT 0.9,
      note TEXT,
      source TEXT NOT NULL DEFAULT 'aprendida',
      hits INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      owner TEXT NOT NULL DEFAULT 'pessoal',
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      amount_cents INTEGER,
      due_day INTEGER,
      typical_day INTEGER,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bill_occurrences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pendente',
      paid_cents INTEGER,
      paid_date TEXT,
      transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(bill_id, month)
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner TEXT NOT NULL DEFAULT 'pessoal',
      month TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      limit_cents INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(owner, month, category_id)
    );

    CREATE TABLE IF NOT EXISTS goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      owner TEXT NOT NULL DEFAULT 'pessoal',
      kind TEXT NOT NULL DEFAULT 'pessoal',
      target_cents INTEGER NOT NULL,
      saved_cents INTEGER NOT NULL DEFAULT 0,
      deadline TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      lender TEXT NOT NULL DEFAULT '',
      owner TEXT NOT NULL DEFAULT 'pessoal',
      principal_cents INTEGER NOT NULL,
      total_cents INTEGER NOT NULL,
      monthly_cents INTEGER NOT NULL,
      months INTEGER NOT NULL,
      paid_months INTEGER NOT NULL DEFAULT 0,
      first_due_date TEXT NOT NULL,
      settled INTEGER NOT NULL DEFAULT 0,
      settled_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS insights (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      scope TEXT NOT NULL DEFAULT 'all',
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      text TEXT NOT NULL,
      tone TEXT NOT NULL DEFAULT 'info',
      status TEXT NOT NULL DEFAULT 'novo',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS statement_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      balance_cents INTEGER NOT NULL,
      import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(account_id, date)
    );

    CREATE INDEX IF NOT EXISTS idx_accounts_owner ON accounts(owner, archived);
    CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date);
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_tx_type_date ON transactions(type, date);
    CREATE INDEX IF NOT EXISTS idx_tx_invoice_month ON transactions(account_id, invoice_month);
    CREATE INDEX IF NOT EXISTS idx_tx_external_id ON transactions(external_id);
    CREATE INDEX IF NOT EXISTS idx_tx_status ON transactions(status);
    CREATE INDEX IF NOT EXISTS idx_tx_transfer_group ON transactions(transfer_group);
    CREATE INDEX IF NOT EXISTS idx_tx_installment_group ON transactions(installment_group_id);
    CREATE INDEX IF NOT EXISTS idx_card_inv_pay_card_month ON card_invoice_payments(card_account_id, invoice_month);
    CREATE INDEX IF NOT EXISTS idx_imports_hash ON imports(file_hash, account_id);
    CREATE INDEX IF NOT EXISTS idx_rules_source ON rules(source, pattern);
    CREATE INDEX IF NOT EXISTS idx_bills_owner ON bills(owner, active);
    CREATE INDEX IF NOT EXISTS idx_budgets_owner_month ON budgets(owner, month);
    CREATE INDEX IF NOT EXISTS idx_statement_balances_account ON statement_balances(account_id, date);
  `);

  db.prepare(
    `INSERT INTO app_meta (key, value, updated_at) VALUES ('schema_version', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
  ).run(String(SCHEMA_VERSION));
}

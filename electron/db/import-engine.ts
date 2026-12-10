import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AccountKind,
  AppProfile,
  ImportPreviewRow,
  ImportResultView,
  OwnerScope,
  TxOrigin,
  TxStatus,
  TxType,
} from '../../src/shared/types';
import {
  addDays,
  clampDayInMonth,
  computeInvoiceMonth,
  daysBetween,
  normalizeText,
  parseMoneyToCents,
  shiftMonth,
  splitInstallments,
  todayIso,
  tokens,
} from '../../src/shared/format';

export interface ImportResolvedAccount {
  id: number;
  slug: string;
  name: string;
  kind: AccountKind;
  owner: OwnerScope;
  closingDay: number;
  dueDay: number;
}

export interface ClassificationOutput {
  type: TxType;
  categoryId: number | null;
  categoryName: string | null;
  status: TxStatus;
  reviewReason: string | null;
  aiConfidence: number | null;
}

export interface ImportHost {
  db: DatabaseSync;
  getProfile(): AppProfile;
  resolveAccount(ref: string | number): ImportResolvedAccount | null;
  classifyCandidate(input: {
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
  }): ClassificationOutput;
  reconcile(): { transfersPaired: number; refundsLinked: number };
}

interface ParsedRow {
  date: string;
  time: string | null;
  amountCents: number;
  description: string;
  merchant: string | null;
  counterparty: string | null;
  externalId: string | null;
  kind: string | null;
  explicitType?: TxType;
  explicitCategory?: string | null;
  notes?: string | null;
  accountRef?: string | number | null;
  invoiceMonth?: string | null;
  installmentsCount?: number;
  installmentAmountMode?: 'total' | 'per_installment';
  installmentNumber?: number | null;
  installmentTotal?: number | null;
  confidence?: number;
}

interface ParsedImportBundle {
  format: 'ofx' | 'csv' | 'ai_json';
  rows: ParsedRow[];
  warnings: string[];
  statementBalance?: { date: string; balanceCents: number } | null;
  defaultAccountOverride?: string | number | null;
}

function decodeBuffer(buf: Buffer): string {
  const utf8 = buf.toString('utf8');
  if (/CHARSET\s*:\s*1252|ENCODING\s*:\s*USASCII/i.test(utf8.slice(0, 600)) || utf8.includes('\uFFFD')) {
    return buf.toString('latin1');
  }
  return utf8.replace(/^\uFEFF/, '');
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .trim();
}

function extractOfxTag(block: string, tag: string): string | null {
  const re = new RegExp(`<${tag}>\\s*([^<\\r\\n]+)`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : null;
}

function parseOfxDate(raw: string | null): { date: string; time: string | null } | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8) return null;
  const y = digits.slice(0, 4);
  const m = digits.slice(4, 6);
  const d = digits.slice(6, 8);
  const date = `${y}-${m}-${d}`;
  if (digits.length >= 12) {
    const hh = digits.slice(8, 10);
    const mm = digits.slice(10, 12);
    if (`${hh}${mm}` !== '0000' && `${hh}${mm}` !== '1200') {
      return { date, time: `${hh}:${mm}` };
    }
  }
  return { date, time: null };
}

function parseOfxAmountCents(raw: string | null): number {
  if (!raw) return 0;
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (cleaned.includes(',') && !cleaned.includes('.')) {
    return parseMoneyToCents(cleaned);
  }
  const num = Number(cleaned.replace(/,/g, ''));
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

export function parseOfxContent(text: string): ParsedImportBundle {
  const warnings: string[] = [];
  const rows: ParsedRow[] = [];

  const blockRe = /<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>|<\/BANKTRANLIST>))/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(text)) !== null) {
    const block = match[1];
    const dt = parseOfxDate(extractOfxTag(block, 'DTPOSTED'));
    const amtRaw = extractOfxTag(block, 'TRNAMT');
    if (!dt || !amtRaw) continue;

    const amountCents = parseOfxAmountCents(amtRaw);
    if (amountCents === 0) continue;

    const fitid = extractOfxTag(block, 'FITID');
    const name = extractOfxTag(block, 'NAME');
    const memo = extractOfxTag(block, 'MEMO');
    const trntype = extractOfxTag(block, 'TRNTYPE');

    const description =
      name && memo && normalizeText(name) !== normalizeText(memo)
        ? `${name} — ${memo}`
        : memo || name || 'Lançamento OFX';

    rows.push({
      date: dt.date,
      time: dt.time,
      amountCents,
      description,
      merchant: name || null,
      counterparty: name || null,
      externalId: fitid ? `ofx:${fitid}` : null,
      kind: trntype ? trntype.toLowerCase() : null,
    });
  }

  // Extract LEDGERBAL for statement balance checks
  let statementBalance: { date: string; balanceCents: number } | null = null;
  const ledgerMatch = text.match(/<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|<\/CCSTMTRS>)/i);
  if (ledgerMatch) {
    const balAmt = extractOfxTag(ledgerMatch[1], 'BALAMT');
    const dtAsOf = parseOfxDate(extractOfxTag(ledgerMatch[1], 'DTASOF'));
    if (balAmt && dtAsOf) {
      statementBalance = {
        date: dtAsOf.date,
        balanceCents: parseOfxAmountCents(balAmt),
      };
    }
  }

  if (rows.length === 0) {
    warnings.push('Nenhum lançamento <STMTTRN> encontrado no arquivo OFX.');
  }

  return { format: 'ofx', rows, warnings, statementBalance };
}

function parseCsvLine(line: string, sep: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!s) return null;
  // YYYY-MM-DD (optionally with time)
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // DD/MM/YYYY or DD-MM-YYYY
  const br4 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (br4) {
    const d = br4[1].padStart(2, '0');
    const m = br4[2].padStart(2, '0');
    return `${br4[3]}-${m}-${d}`;
  }
  // DD/MM/YY
  const br2 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/);
  if (br2) {
    const d = br2[1].padStart(2, '0');
    const m = br2[2].padStart(2, '0');
    const y = Number(br2[3]) >= 70 ? `19${br2[3]}` : `20${br2[3]}`;
    return `${y}-${m}-${d}`;
  }
  return null;
}

function parseCsvAmount(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  // Accounting negative format (123,45)
  const paren = trimmed.match(/^\((.+)\)$/);
  if (paren) {
    return -Math.abs(parseMoneyToCents(paren[1]));
  }
  return parseMoneyToCents(trimmed);
}

function extractInstallmentHint(text: string): { number: number; total: number } | null {
  const m = text.match(/(?:parcela\s+)?(\d{1,2})\s*\/\s*(\d{1,2})\b/i);
  if (!m) return null;
  const num = Number(m[1]);
  const tot = Number(m[2]);
  if (num >= 1 && tot >= 2 && tot <= 48 && num <= tot) {
    return { number: num, total: tot };
  }
  return null;
}

export function parseCsvContent(text: string, isCreditCard: boolean): ParsedImportBundle {
  const warnings: string[] = [];
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length < 2) {
    return { format: 'csv', rows: [], warnings: ['Arquivo CSV vazio ou sem linhas de dados.'] };
  }

  let headerIdx = -1;
  let sep = ';';
  let headers: string[] = [];

  const isDateHeader = (h: string) =>
    /^(DATA|DATE|DT|DATA LANCAMENTO|DATA DA COMPRA|DATA TRANSACAO|DATA MOVIMENTO|DATA DO LANCAMENTO)$/.test(h);
  const isAmountHeader = (h: string) =>
    /^(VALOR|AMOUNT|VALOR R|VALOR BRL|QUANTIA|TOTAL|CREDITO|DEBITO|ENTRADA|SAIDA)$/.test(h);

  for (let i = 0; i < Math.min(rawLines.length, 20); i++) {
    const line = rawLines[i];
    const candidates: Array<{ s: string; count: number }> = [
      { s: ';', count: (line.match(/;/g) || []).length },
      { s: ',', count: (line.match(/,/g) || []).length },
      { s: '\t', count: (line.match(/\t/g) || []).length },
    ].sort((a, b) => b.count - a.count);

    const bestSep = candidates[0].count > 0 ? candidates[0].s : ',';
    const cols = parseCsvLine(line, bestSep).map((c) => normalizeText(c));
    if (cols.some(isDateHeader) && cols.some(isAmountHeader)) {
      headerIdx = i;
      sep = bestSep;
      headers = cols;
      break;
    }
  }

  if (headerIdx === -1) {
    // Fallback to first line
    headerIdx = 0;
    sep = (rawLines[0].match(/;/g) || []).length >= (rawLines[0].match(/,/g) || []).length ? ';' : ',';
    headers = parseCsvLine(rawLines[0], sep).map((c) => normalizeText(c));
    warnings.push('Cabeçalho CSV padrão não reconhecido com certeza; usando primeira linha.');
  }

  const findCol = (patterns: RegExp[]): number =>
    headers.findIndex((h) => patterns.some((re) => re.test(h)));

  const colDate = findCol([/^DATA$/, /^DATE$/, /^DT$/, /DATA.*(COMPRA|LANCAMENTO|TRANSACAO|MOVIMENTO)/]);
  const colAmount = findCol([/^VALOR$/, /^AMOUNT$/, /^VALOR R/, /^VALOR BRL/, /^QUANTIA$/, /^TOTAL$/]);
  const colCredit = findCol([/^CREDITO$/, /^ENTRADA$/]);
  const colDebit = findCol([/^DEBITO$/, /^SAIDA$/]);
  const colDc = findCol([/^D C$/, /^DC$/, /^TIPO OPERACAO$/, /^NATUREZA$/]);
  const colDesc = findCol([
    /^DESCRICAO$/,
    /^HISTORICO$/,
    /^TITULO$/,
    /^TITLE$/,
    /^LANCAMENTO$/,
    /^MEMO$/,
    /^DETALHES$/,
    /^ESTABELECIMENTO$/,
  ]);
  const colMerchant = findCol([/^ESTABELECIMENTO$/, /^DESTINATARIO$/, /^FAVORECIDO$/, /^CONTRAPARTE$/, /^NOME$/]);
  const colId = findCol([/^IDENTIFICADOR$/, /^FITID$/, /^ID$/, /^CODIGO$/, /^REFERENCIA$/]);
  const colBalance = findCol([/^SALDO$/, /^BALANCE$/, /^SALDO DIA$/]);

  if (colDate === -1 || (colAmount === -1 && colCredit === -1 && colDebit === -1)) {
    return {
      format: 'csv',
      rows: [],
      warnings: ['Não foi possível identificar as colunas de Data e Valor no arquivo CSV.'],
    };
  }

  const rows: ParsedRow[] = [];
  let latestBalance: { date: string; balanceCents: number } | null = null;

  for (let i = headerIdx + 1; i < rawLines.length; i++) {
    const cols = parseCsvLine(rawLines[i], sep);
    if (cols.length <= colDate) continue;

    const date = parseFlexibleDate(cols[colDate] ?? '');
    if (!date) continue;

    let amountCents = 0;
    if (colAmount !== -1) {
      amountCents = parseCsvAmount(cols[colAmount] ?? '');
      if (colDc !== -1 && cols[colDc]) {
        const dc = normalizeText(cols[colDc]);
        if (dc === 'D' || dc === 'DEBITO' || dc === 'SAIDA') amountCents = -Math.abs(amountCents);
        else if (dc === 'C' || dc === 'CREDITO' || dc === 'ENTRADA') amountCents = Math.abs(amountCents);
      }
    } else {
      const cr = colCredit !== -1 ? Math.abs(parseCsvAmount(cols[colCredit] ?? '')) : 0;
      const db = colDebit !== -1 ? Math.abs(parseCsvAmount(cols[colDebit] ?? '')) : 0;
      amountCents = cr - db;
    }

    if (colBalance !== -1 && cols[colBalance]) {
      const balCents = parseCsvAmount(cols[colBalance]);
      if (!latestBalance || date >= latestBalance.date) {
        latestBalance = { date, balanceCents: balCents };
      }
    }

    if (amountCents === 0) continue;

    const descRaw = colDesc !== -1 ? (cols[colDesc] ?? '').trim() : '';
    const merchRaw = colMerchant !== -1 ? (cols[colMerchant] ?? '').trim() : '';
    const description = descRaw || merchRaw || 'Lançamento CSV';
    const merchant = merchRaw || (descRaw ? descRaw : null);
    const idRaw = colId !== -1 ? (cols[colId] ?? '').trim() : '';
    const instHint = isCreditCard ? extractInstallmentHint(description) : null;

    rows.push({
      date,
      time: null,
      amountCents,
      description,
      merchant,
      counterparty: merchRaw || null,
      externalId: idRaw ? `csv:${idRaw}` : null,
      kind: isCreditCard ? 'credito' : null,
      installmentNumber: instHint?.number ?? null,
      installmentTotal: instHint?.total ?? null,
    });
  }

  // Brazilian credit card CSVs (e.g. Nubank) often list purchases as POSITIVE numbers and invoice payments as NEGATIVE.
  if (isCreditCard && rows.length > 0) {
    const posCount = rows.filter((r) => r.amountCents > 0).length;
    const negPaymentRow = rows.some(
      (r) => r.amountCents < 0 && /PAGAMENTO\s+(RECEBIDO|DE\s+FATURA|FATURA|EFETUADO)/i.test(normalizeText(r.description)),
    );
    if (posCount > rows.length / 2 || negPaymentRow) {
      const filtered: ParsedRow[] = [];
      let skippedPayments = 0;
      for (const r of rows) {
        if (/PAGAMENTO\s+(RECEBIDO|DE\s+FATURA|FATURA|EFETUADO)/i.test(normalizeText(r.description))) {
          skippedPayments++;
          continue;
        }
        filtered.push({ ...r, amountCents: -r.amountCents });
      }
      rows.length = 0;
      rows.push(...filtered);
      if (skippedPayments > 0) {
        warnings.push(
          `${skippedPayments} linha(s) de pagamento de fatura na fatura do cartão foram ignoradas (registre pagamentos pela conta bancária via "Pagar fatura").`,
        );
      }
    }
  }

  if (rows.length === 0) {
    warnings.push('Nenhuma transação válida encontrada no arquivo CSV.');
  }

  return { format: 'csv', rows, warnings, statementBalance: latestBalance };
}

export function parseAiJsonContent(jsonText: string): ParsedImportBundle {
  const warnings: string[] = [];
  const cleaned = jsonText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    return { format: 'ai_json', rows: [], warnings: ['JSON vazio.'] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      format: 'ai_json',
      rows: [],
      warnings: [`JSON inválido: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  let items: unknown[] = [];
  let defaultAccountOverride: string | number | null = null;

  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    defaultAccountOverride =
      (obj.account as string | number | undefined) ??
      (obj.accountSlug as string | undefined) ??
      (obj.conta as string | undefined) ??
      null;
    const arr = obj.transactions ?? obj.items ?? obj.lancamentos;
    if (Array.isArray(arr)) {
      items = arr;
    } else if (obj.date || obj.data || obj.amountCents !== undefined || obj.amount !== undefined || obj.valor !== undefined) {
      items = [obj];
    }
  }

  const rows: ParsedRow[] = [];
  const validTypes: Set<string> = new Set([
    'despesa',
    'receita',
    'transferencia_interna',
    'retirada_prolabore',
    'pagamento_fatura',
    'estorno',
  ]);

  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;

    const rawDate = String(item.date ?? item.data ?? todayIso());
    const date = parseFlexibleDate(rawDate);
    if (!date) {
      warnings.push(`Item #${i + 1}: data inválida ("${rawDate}"), ignorado.`);
      continue;
    }

    let amountCents: number;
    if (typeof item.amountCents === 'number' && Number.isFinite(item.amountCents)) {
      amountCents = Math.round(item.amountCents);
    } else if (item.amount !== undefined) {
      amountCents = parseMoneyToCents(item.amount as string | number);
    } else if (item.valor !== undefined) {
      amountCents = parseMoneyToCents(item.valor as string | number);
    } else {
      warnings.push(`Item #${i + 1}: valor ausente, ignorado.`);
      continue;
    }

    if (amountCents === 0) {
      warnings.push(`Item #${i + 1}: valor zerado, ignorado.`);
      continue;
    }

    const rawType = typeof item.type === 'string' ? item.type : typeof item.tipo === 'string' ? item.tipo : undefined;
    const explicitType = rawType && validTypes.has(rawType) ? (rawType as TxType) : undefined;

    if (explicitType === 'despesa' && amountCents > 0) amountCents = -amountCents;
    if ((explicitType === 'receita' || explicitType === 'estorno') && amountCents < 0) amountCents = Math.abs(amountCents);

    const description = String(
      item.description ?? item.descricao ?? item.merchant ?? item.estabelecimento ?? 'Lançamento IA',
    ).trim();
    const merchant =
      item.merchant != null
        ? String(item.merchant).trim() || null
        : item.estabelecimento != null
          ? String(item.estabelecimento).trim() || null
          : null;
    const counterparty =
      item.counterparty != null
        ? String(item.counterparty).trim() || null
        : item.contraparte != null
          ? String(item.contraparte).trim() || null
          : null;
    const externalRef =
      item.externalRef != null
        ? String(item.externalRef).trim() || null
        : item.externalId != null
          ? String(item.externalId).trim() || null
          : null;
    const explicitCategory =
      item.category != null
        ? String(item.category).trim() || null
        : item.categoria != null
          ? String(item.categoria).trim() || null
          : null;
    const notes =
      item.notes != null
        ? String(item.notes).trim() || null
        : item.observacoes != null
          ? String(item.observacoes).trim() || null
          : null;
    const accountRef =
      (item.account as string | number | undefined) ??
      (item.accountSlug as string | undefined) ??
      (item.conta as string | undefined) ??
      null;
    const invoiceMonthRaw = item.invoiceMonth ?? item.fatura;
    const invoiceMonth =
      typeof invoiceMonthRaw === 'string' && /^\d{4}-\d{2}$/.test(invoiceMonthRaw) ? invoiceMonthRaw : null;

    const instRaw = Number(item.installmentsCount ?? item.parcelas ?? 1);
    const installmentsCount = Number.isFinite(instRaw) && instRaw >= 2 ? Math.min(48, Math.trunc(instRaw)) : 1;
    const installmentAmountMode =
      item.installmentAmountMode === 'per_installment' ? 'per_installment' : 'total';
    const confidence =
      typeof item.confidence === 'number' && Number.isFinite(item.confidence) ? item.confidence : undefined;

    rows.push({
      date,
      time: typeof item.time === 'string' ? item.time : null,
      amountCents,
      description,
      merchant,
      counterparty,
      externalId: externalRef,
      kind: typeof item.kind === 'string' ? item.kind : null,
      explicitType,
      explicitCategory,
      notes,
      accountRef,
      invoiceMonth,
      installmentsCount,
      installmentAmountMode,
      confidence,
    });
  }

  if (rows.length === 0 && warnings.length === 0) {
    warnings.push('Nenhum lançamento encontrado no pacote JSON.');
  }

  return { format: 'ai_json', rows, warnings, defaultAccountOverride };
}

interface ExistingCandidateRow {
  id: number;
  date: string;
  amount_cents: number;
  description: string;
  merchant: string | null;
  counterparty: string | null;
  origin: TxOrigin;
  statement_matched: number;
  external_id: string | null;
}

function tokenOverlapScore(a: string, b: string): number {
  const ta = new Set(tokens(a).filter((t) => t.length >= 3));
  const tb = new Set(tokens(b).filter((t) => t.length >= 3));
  if (ta.size === 0 || tb.size === 0) return 0;
  let overlap = 0;
  for (const t of ta) {
    if (tb.has(t)) overlap++;
  }
  return overlap / Math.min(ta.size, tb.size);
}

function buildFallbackExternalId(
  accountSlug: string,
  row: ParsedRow,
  occurrenceIndex: number,
): string {
  if (row.externalId) {
    return `${accountSlug}:${row.externalId}`;
  }
  const key = `${accountSlug}|${row.date}|${row.amountCents}|${normalizeText(row.description)}|${occurrenceIndex}`;
  const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
  return `hash:${hash}`;
}

function runImportPipeline(
  host: ImportHost,
  params: {
    fileName: string;
    rawBuffer: Buffer;
    bundle: ParsedImportBundle;
    defaultAccount: ImportResolvedAccount;
    commit: boolean;
  },
): ImportResultView {
  const { db } = host;
  const { fileName, rawBuffer, bundle, defaultAccount, commit } = params;
  const fileHash = crypto.createHash('sha256').update(rawBuffer).digest('hex');

  const priorImport = db
    .prepare(`SELECT id FROM imports WHERE file_hash = ? AND account_id = ? LIMIT 1`)
    .get(fileHash, defaultAccount.id) as { id: number } | undefined;
  const alreadyImported = Boolean(priorImport);

  const warnings = [...bundle.warnings];
  if (alreadyImported) {
    warnings.unshift('Este arquivo já foi importado anteriormente nesta conta (duplicados serão ignorados).');
  }

  const originForImport: TxOrigin = bundle.format === 'ai_json' ? 'codex' : 'extrato';
  const matchedExistingIds = new Set<number>();
  const occurrenceCounter = new Map<string, number>();

  const preview: ImportPreviewRow[] = [];
  let inserted = 0;
  let duplicates = 0;
  let matched = 0;
  let periodStart: string | null = null;
  let periodEnd: string | null = null;

  interface PlannedAction {
    account: ImportResolvedAccount;
    row: ParsedRow;
    externalId: string;
    classification: ClassificationOutput;
    action: 'novo' | 'duplicado' | 'casado_manual';
    matchedTxId: number | null;
    invoiceMonth: string | null;
  }

  const plan: PlannedAction[] = [];

  for (const row of bundle.rows) {
    const account =
      (row.accountRef != null ? host.resolveAccount(row.accountRef) : null) ?? defaultAccount;

    if (!periodStart || row.date < periodStart) periodStart = row.date;
    if (!periodEnd || row.date > periodEnd) periodEnd = row.date;

    const occKey = `${account.slug}|${row.date}|${row.amountCents}|${normalizeText(row.description)}`;
    const occIdx = occurrenceCounter.get(occKey) ?? 0;
    occurrenceCounter.set(occKey, occIdx + 1);

    const externalId = buildFallbackExternalId(account.slug, row, occIdx);

    const classification = host.classifyCandidate({
      accountOwner: account.owner,
      accountKind: account.kind,
      amountCents: row.amountCents,
      type: row.explicitType,
      category: row.explicitCategory,
      merchant: row.merchant,
      counterparty: row.counterparty,
      description: row.description,
      origin: originForImport,
      confidence: row.confidence,
    });

    const invoiceMonth =
      account.kind === 'cartao_credito'
        ? row.invoiceMonth || computeInvoiceMonth(row.date, account.closingDay, account.dueDay)
        : null;

    // 1. Exact external_id duplicate check (including installment 1/N ref)
    const extMatch = db
      .prepare(
        `SELECT id FROM transactions
         WHERE account_id = ? AND (external_id = ? OR external_id = ?)
         LIMIT 1`,
      )
      .get(account.id, externalId, `${externalId}:1/${row.installmentsCount ?? 1}`) as
      | { id: number }
      | undefined;

    if (extMatch) {
      duplicates++;
      plan.push({
        account,
        row,
        externalId,
        classification,
        action: 'duplicado',
        matchedTxId: extMatch.id,
        invoiceMonth,
      });
      preview.push({
        date: row.date,
        amountCents: row.amountCents,
        description: row.description,
        merchant: row.merchant,
        type: classification.type,
        categoryName: classification.categoryName,
        status: classification.status,
        action: 'duplicado',
        installmentsCount: row.installmentsCount,
        invoiceMonth,
      });
      continue;
    }

    // 2. Existing statement duplicate (same account, date, amount, description)
    // Also recognizes manual/AI transactions already reconciled with a prior statement (statement_matched = 1)
    const stmtDupCandidates = db
      .prepare(
        `SELECT id, date, description, merchant, counterparty, origin, statement_matched
         FROM transactions
         WHERE account_id = ? AND amount_cents = ?
           AND (
             (date = ? AND origin = 'extrato')
             OR (statement_matched = 1 AND date BETWEEN ? AND ?)
           )`,
      )
      .all(
        account.id,
        row.amountCents,
        row.date,
        addDays(row.date, -2),
        addDays(row.date, 2),
      ) as unknown as Array<{
      id: number;
      date: string;
      description: string;
      merchant: string | null;
      counterparty: string | null;
      origin: TxOrigin;
      statement_matched: number;
    }>;

    const normDesc = normalizeText(row.description);
    const rowSearchText = `${row.merchant ?? ''} ${row.counterparty ?? ''} ${row.description}`;
    const exactStmtDup = stmtDupCandidates.find((s) => {
      if (matchedExistingIds.has(s.id)) return false;
      if (s.origin === 'extrato' && s.date === row.date) {
        return (
          normalizeText(s.description) === normDesc ||
          tokenOverlapScore(s.description, row.description) >= 0.7
        );
      }
      if (s.statement_matched === 1) {
        const existingText = `${s.merchant ?? ''} ${s.counterparty ?? ''} ${s.description}`;
        return (
          alreadyImported ||
          normalizeText(s.description) === normDesc ||
          tokenOverlapScore(existingText, rowSearchText) >= 0.4
        );
      }
      return false;
    });
    if (exactStmtDup) {
      matchedExistingIds.add(exactStmtDup.id);
      duplicates++;
      plan.push({
        account,
        row,
        externalId,
        classification,
        action: 'duplicado',
        matchedTxId: exactStmtDup.id,
        invoiceMonth,
      });
      preview.push({
        date: row.date,
        amountCents: row.amountCents,
        description: row.description,
        merchant: row.merchant,
        type: classification.type,
        categoryName: classification.categoryName,
        status: classification.status,
        action: 'duplicado',
        installmentsCount: row.installmentsCount,
        invoiceMonth,
      });
      continue;
    }

    // 3. Match existing manual / codex / print transaction within ±2 days (anti-duplication!)
    const fromDate = addDays(row.date, -2);
    const toDate = addDays(row.date, 2);
    const matchOriginFilter =
      bundle.format === 'ai_json'
        ? `origin IN ('extrato', 'manual', 'codex', 'print')`
        : `origin IN ('manual', 'codex', 'print') AND statement_matched = 0`;

    const candidates = db
      .prepare(
        `SELECT id, date, amount_cents, description, merchant, counterparty,
                origin, statement_matched, external_id
         FROM transactions
         WHERE account_id = ? AND amount_cents = ? AND date BETWEEN ? AND ? AND ${matchOriginFilter}`,
      )
      .all(account.id, row.amountCents, fromDate, toDate) as unknown as ExistingCandidateRow[];

    let bestMatch: ExistingCandidateRow | null = null;
    let bestScore = -1;

    for (const c of candidates) {
      if (matchedExistingIds.has(c.id)) continue;
      const dayDiff = Math.abs(daysBetween(c.date, row.date));
      const textOverlap = tokenOverlapScore(
        `${c.merchant ?? ''} ${c.counterparty ?? ''} ${c.description}`,
        `${row.merchant ?? ''} ${row.counterparty ?? ''} ${row.description}`,
      );
      // For AI JSON against existing extrato/manual, treat as duplicate; for statement against manual, casado_manual!
      const score = (3 - dayDiff) * 2 + textOverlap * 5;
      if (score > bestScore) {
        bestScore = score;
        bestMatch = c;
      }
    }

    if (bestMatch) {
      matchedExistingIds.add(bestMatch.id);
      const isAiDup = bundle.format === 'ai_json';
      const action: 'duplicado' | 'casado_manual' = isAiDup ? 'duplicado' : 'casado_manual';
      if (isAiDup) duplicates++;
      else matched++;

      plan.push({
        account,
        row,
        externalId,
        classification,
        action,
        matchedTxId: bestMatch.id,
        invoiceMonth,
      });
      preview.push({
        date: row.date,
        amountCents: row.amountCents,
        description: row.description,
        merchant: row.merchant,
        type: classification.type,
        categoryName: classification.categoryName,
        status: classification.status,
        action,
        installmentsCount: row.installmentsCount,
        invoiceMonth,
      });
      continue;
    }

    // 4. New row!
    const countToInsert =
      account.kind === 'cartao_credito' && (row.installmentsCount ?? 1) >= 2
        ? row.installmentsCount!
        : 1;
    inserted += countToInsert;

    plan.push({
      account,
      row,
      externalId,
      classification,
      action: 'novo',
      matchedTxId: null,
      invoiceMonth,
    });
    preview.push({
      date: row.date,
      amountCents: row.amountCents,
      description: row.description,
      merchant: row.merchant,
      type: classification.type,
      categoryName: classification.categoryName,
      status: classification.status,
      action: 'novo',
      installmentsCount: row.installmentsCount,
      invoiceMonth,
    });
  }

  if (commit) {
    db.exec('BEGIN');
    try {
      const impRes = db
        .prepare(
          `INSERT INTO imports (
             file_name, file_hash, format, account_id, period_start, period_end,
             rows_count, inserted_count, duplicates_count, matched_count
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          fileName,
          fileHash,
          bundle.format,
          defaultAccount.id,
          periodStart,
          periodEnd,
          bundle.rows.length,
          inserted,
          duplicates,
          matched,
        );
      const importId = Number(impRes.lastInsertRowid);

      const updateMatchedStmt = db.prepare(`
        UPDATE transactions
        SET statement_matched = 1,
            locked = 1,
            external_id = COALESCE(external_id, ?),
            import_id = COALESCE(import_id, ?),
            updated_at = datetime('now')
        WHERE id = ?
      `);

      const insertTxStmt = db.prepare(`
        INSERT INTO transactions (
          account_id, date, time, amount_cents, currency, type, kind,
          category_id, merchant, counterparty, description, origin, status,
          review_reason, ai_confidence, statement_matched, invoice_month,
          installment_group_id, installment_number, installment_total,
          notes, locked, external_id, import_id
        ) VALUES (?, ?, ?, ?, 'BRL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const isStatement = bundle.format !== 'ai_json';

      for (const item of plan) {
        if (item.action === 'duplicado') continue;

        if (item.action === 'casado_manual' && item.matchedTxId != null) {
          updateMatchedStmt.run(item.externalId, importId, item.matchedTxId);
          continue;
        }

        const n =
          item.account.kind === 'cartao_credito' && (item.row.installmentsCount ?? 1) >= 2
            ? item.row.installmentsCount!
            : 1;

        if (n >= 2) {
          const amounts =
            item.row.installmentAmountMode === 'per_installment'
              ? Array.from({ length: n }, () => item.row.amountCents)
              : splitInstallments(item.row.amountCents, n);
          const groupId = `inst-${crypto.randomUUID().slice(0, 12)}`;
          const baseInvoiceMonth =
            item.invoiceMonth ||
            computeInvoiceMonth(item.row.date, item.account.closingDay, item.account.dueDay);
          const purchaseDay = Number(item.row.date.slice(8, 10));
          const purchaseMonth = item.row.date.slice(0, 7);

          for (let i = 0; i < n; i++) {
            const shiftedDateMonth = shiftMonth(purchaseMonth, i);
            const [sy, sm] = shiftedDateMonth.split('-').map(Number);
            const instDate = clampDayInMonth(sy, sm, purchaseDay);
            const invMonth = shiftMonth(baseInvoiceMonth, i);
            const instExtId = `${item.externalId}:${i + 1}/${n}`;

            insertTxStmt.run(
              item.account.id,
              instDate,
              item.row.time,
              amounts[i],
              item.classification.type,
              item.row.kind ?? 'credito',
              item.classification.categoryId,
              item.row.merchant,
              item.row.counterparty,
              item.row.description,
              i === 0 ? originForImport : 'parcelamento',
              item.classification.status,
              item.classification.reviewReason,
              item.classification.aiConfidence,
              isStatement ? 1 : 0,
              invMonth,
              groupId,
              i + 1,
              n,
              item.row.notes ?? null,
              isStatement ? 1 : 0,
              instExtId,
              importId,
            );
          }
        } else {
          insertTxStmt.run(
            item.account.id,
            item.row.date,
            item.row.time,
            item.row.amountCents,
            item.classification.type,
            item.row.kind,
            item.classification.categoryId,
            item.row.merchant,
            item.row.counterparty,
            item.row.description,
            originForImport,
            item.classification.status,
            item.classification.reviewReason,
            item.classification.aiConfidence,
            isStatement ? 1 : 0,
            item.invoiceMonth,
            null,
            item.row.installmentNumber ?? null,
            item.row.installmentTotal ?? null,
            item.row.notes ?? null,
            isStatement ? 1 : 0,
            item.externalId,
            importId,
          );
        }
      }

      if (bundle.statementBalance && defaultAccount.kind !== 'cartao_credito') {
        db.prepare(
          `INSERT INTO statement_balances (account_id, date, balance_cents, import_id)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(account_id, date) DO UPDATE SET
             balance_cents = excluded.balance_cents,
             import_id = excluded.import_id`,
        ).run(
          defaultAccount.id,
          bundle.statementBalance.date,
          bundle.statementBalance.balanceCents,
          importId,
        );
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    // Reconcile paired transfers and refunds after committing
    host.reconcile();
  }

  return {
    committed: commit,
    fileName,
    format: bundle.format,
    accountSlug: defaultAccount.slug,
    accountName: defaultAccount.name,
    periodStart,
    periodEnd,
    alreadyImported,
    counts: {
      rows: bundle.rows.length,
      inserted,
      duplicates,
      matched,
    },
    warnings,
    preview,
  };
}

export function importStatementFile(
  host: ImportHost,
  payload: { fileName: string; contentBase64: string; accountSlug: string },
  commit: boolean,
): ImportResultView {
  const account = host.resolveAccount(payload.accountSlug);
  if (!account) {
    throw new Error(`Conta não encontrada para importação: "${payload.accountSlug}".`);
  }

  const rawBuffer = Buffer.from(payload.contentBase64, 'base64');
  const text = decodeBuffer(rawBuffer);
  const lowerName = payload.fileName.toLowerCase();
  const looksOfx =
    lowerName.endsWith('.ofx') ||
    lowerName.endsWith('.qfx') ||
    /<OFX>|<STMTTRN>|OFXHEADER/i.test(text.slice(0, 2000));

  const bundle = looksOfx
    ? parseOfxContent(text)
    : parseCsvContent(text, account.kind === 'cartao_credito');

  return runImportPipeline(host, {
    fileName: payload.fileName,
    rawBuffer,
    bundle,
    defaultAccount: account,
    commit,
  });
}

export function importAiJsonBatch(
  host: ImportHost,
  payload: { jsonText: string; defaultAccountSlug?: string },
  commit: boolean,
): ImportResultView {
  const rawBuffer = Buffer.from(payload.jsonText, 'utf8');
  const bundle = parseAiJsonContent(payload.jsonText);

  const fallbackRef = payload.defaultAccountSlug || bundle.defaultAccountOverride || null;
  let defaultAccount = fallbackRef != null ? host.resolveAccount(fallbackRef) : null;

  if (!defaultAccount && bundle.rows.length > 0 && bundle.rows[0].accountRef != null) {
    defaultAccount = host.resolveAccount(bundle.rows[0].accountRef);
  }

  if (!defaultAccount) {
    // Try picking first non-archived account if none specified
    const firstRow = host.db
      .prepare(`SELECT id FROM accounts WHERE archived = 0 ORDER BY sort ASC, id ASC LIMIT 1`)
      .get() as { id: number } | undefined;
    if (firstRow) {
      defaultAccount = host.resolveAccount(firstRow.id);
    }
  }

  if (!defaultAccount) {
    throw new Error('Nenhuma conta configurada ou encontrada para importar o pacote JSON.');
  }

  return runImportPipeline(host, {
    fileName: 'pacote-ia.json',
    rawBuffer,
    bundle,
    defaultAccount,
    commit,
  });
}

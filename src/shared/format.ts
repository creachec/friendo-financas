// Utilitários determinísticos de dinheiro, datas, ciclos de fatura e normalização de texto.

const TZ = 'America/Sao_Paulo';
const MINUS = '−';

export function money(cents: number, currency = 'BRL'): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency })
    .format(safe / 100)
    .replace('-', MINUS);
}

export function signedMoney(cents: number, currency = 'BRL'): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return `${safe > 0 ? '+' : ''}${money(safe, currency)}`;
}

export function compactMoney(cents: number): string {
  const value = cents / 100;
  if (Math.abs(value) < 1000) return `R$ ${Math.round(value)}`.replace('-', MINUS);
  return `R$ ${(value / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`.replace('-', MINUS);
}

export function parseMoneyToCents(input: string | number | null | undefined): number {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? Math.round(input * 100) : 0;
  }
  const raw = String(input ?? '').trim();
  if (!raw) return 0;
  const negative = raw.startsWith('-') || raw.startsWith('−');
  const cleaned = raw.replace(/[R$\s−]/g, '').replace(/^-/, '');
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) return 0;
  const cents = Math.round(Math.abs(num) * 100);
  return negative ? -cents : cents;
}

export function formatInputBRL(cents: number): string {
  return (Math.abs(cents) / 100).toFixed(2).replace('.', ',');
}

export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function currentMonthIso(): string {
  return todayIso().slice(0, 7);
}

export function clampDayInMonth(year: number, month1Based: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
  const clamped = Math.max(1, Math.min(Math.trunc(day), lastDay));
  return `${String(year).padStart(4, '0')}-${String(month1Based).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function addDays(isoDate: string, deltaDays: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T12:00:00Z`).getTime();
  const b = new Date(`${toIso}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

export function monthRange(month: string): { start: string; end: string; lastDay: number } {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${month}-01`,
    end: `${month}-${String(lastDay).padStart(2, '0')}`,
    lastDay,
  };
}

/**
 * Calcula o mês de vencimento da fatura (YYYY-MM) para uma compra em `purchaseDate`
 * num cartão com `closingDay` e `dueDay`.
 * Regra brasileira padrão:
 * - Se o dia da compra < closingDay: entra no fechamento do mês da compra.
 * - Se o dia da compra >= closingDay: entra no fechamento do mês seguinte (melhor dia = closingDay).
 * - Se dueDay < closingDay, a fatura fecha num mês e vence no mês seguinte.
 */
export function computeInvoiceMonth(purchaseDate: string, closingDay: number, dueDay: number): string {
  const y = Number(purchaseDate.slice(0, 4));
  const m = Number(purchaseDate.slice(5, 7));
  const d = Number(purchaseDate.slice(8, 10));
  const closingMonth = d >= closingDay ? shiftMonth(`${y}-${String(m).padStart(2, '0')}`, 1) : `${y}-${String(m).padStart(2, '0')}`;
  if (dueDay < closingDay) {
    return shiftMonth(closingMonth, 1);
  }
  return closingMonth;
}

/** Retorna as datas exatas de fechamento e vencimento para uma fatura cujo mês de vencimento é `invoiceMonth`. */
export function invoiceCycleDates(invoiceMonth: string, closingDay: number, dueDay: number): {
  closingDate: string;
  dueDate: string;
  periodStart: string;
} {
  const [dueY, dueM] = invoiceMonth.split('-').map(Number);
  const dueDate = clampDayInMonth(dueY, dueM, dueDay);
  const closingMonth = dueDay < closingDay ? shiftMonth(invoiceMonth, -1) : invoiceMonth;
  const [cY, cM] = closingMonth.split('-').map(Number);
  const closingDate = clampDayInMonth(cY, cM, closingDay);
  const prevClosingMonth = shiftMonth(closingMonth, -1);
  const [pY, pM] = prevClosingMonth.split('-').map(Number);
  const periodStart = clampDayInMonth(pY, pM, closingDay);
  return { closingDate, dueDate, periodStart };
}

export function bestPurchaseDayFor(closingDay: number): number {
  return Math.max(1, Math.min(31, closingDay));
}

/** Divide um valor total em centavos em N parcelas exatas (sobra de centavos na 1ª parcela). */
export function splitInstallments(totalCents: number, count: number): number[] {
  const n = Math.max(1, Math.trunc(count));
  const sign = totalCents < 0 ? -1 : 1;
  const absTotal = Math.abs(Math.round(totalCents));
  const base = Math.floor(absTotal / n);
  const remainder = absTotal - base * n;
  return Array.from({ length: n }, (_, idx) => sign * (base + (idx === 0 ? remainder : 0)));
}

export function dayMonth(iso: string | null | undefined): string {
  if (!iso || iso.length < 10) return '—';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export function fullDate(iso: string | null | undefined): string {
  if (!iso || iso.length < 10) return '—';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export function capitalizeFirst(text: string): string {
  if (!text) return text;
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
}

export function weekdayDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  const formatted = d
    .toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })
    .replace(/\./g, '');
  return capitalizeFirst(formatted);
}

export function monthLabel(month: string): string {
  const d = new Date(`${month}-15T12:00:00`);
  return capitalizeFirst(d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
}

export function monthName(month: string): string {
  const d = new Date(`${month}-15T12:00:00`);
  return d.toLocaleDateString('pt-BR', { month: 'long' });
}

export function monthShort(month: string): string {
  const d = new Date(`${month}-15T12:00:00`);
  return d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function prettyName(value: string): string {
  const text = value.replace(/…/g, '').trim();
  if (!text || text !== text.toUpperCase() || !/\p{L}/u.test(text)) return text;
  return text
    .toLowerCase()
    .replace(/(^|[\s*/.\-])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase());
}

export function normalizeText(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

export function tokens(s: string | null | undefined): string[] {
  const n = normalizeText(s);
  return n ? n.split(' ') : [];
}

export function matchPattern(pattern: string, haystack: string | null | undefined): boolean {
  const p = tokens(pattern);
  const h = tokens(haystack);
  if (!p.length || !h.length || p.length > h.length) return false;
  for (let i = 0; i <= h.length - p.length; i++) {
    let ok = true;
    for (let j = 0; j < p.length; j++) {
      const last = j === p.length - 1;
      if (last ? !h[i + j].startsWith(p[j]) : h[i + j] !== p[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

export function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'conta'
  );
}

export function onlyDigits(s: string | null | undefined): string {
  return (s ?? '').replace(/\D/g, '');
}

export function formatTransactionSaveMessage(
  type: string,
  res: {
    status: string;
    message?: string | null;
    createdCount: number;
    installmentsCreated?: unknown[] | null;
  },
): string {
  if (res.status === 'duplicado' || res.status === 'ja_no_extrato') {
    return res.message || 'Movimentação já existente.';
  }
  if (type === 'retirada_prolabore') {
    return res.message || 'Retirada / Pró-labore registrada nas contas PJ e Pessoal.';
  }
  if (type === 'transferencia_interna') {
    return res.message || 'Transferência interna registrada nas duas contas.';
  }
  if (
    res.createdCount > 1 &&
    Array.isArray(res.installmentsCreated) &&
    res.installmentsCreated.length > 1
  ) {
    return `${res.createdCount} parcelas registradas no cartão com sucesso.`;
  }
  return res.message || 'Movimentação registrada com sucesso.';
}

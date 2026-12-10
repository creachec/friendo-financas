// Servidor HTTP estritamente LOCAL (127.0.0.1) para integração opcional com Antigravity neste PC.
// Nunca faz bind em 0.0.0.0 nem expõe acesso de rede externa.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type {
  BackupInfo,
  CreateTxInput,
  PayInvoiceInput,
  TxFilterParams,
  UpdateTxInput,
  ViewScope,
} from '../../src/shared/types';
import { currentMonthIso, nowIso } from '../../src/shared/format';
import type { FriendoDatabase } from '../db/database';
import { buildCodexContextSnapshot, syncCodexFiles } from './codex-prompt';

const TOKEN_FILENAME = 'api-token.txt';
const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB

export function getApiTokenPath(userDataDir: string): string {
  return path.join(userDataDir, TOKEN_FILENAME);
}

export function getOrCreateApiToken(userDataDir: string): string {
  fs.mkdirSync(userDataDir, { recursive: true });
  const tokenPath = getApiTokenPath(userDataDir);
  if (fs.existsSync(tokenPath)) {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  return regenerateApiToken(userDataDir);
}

export function regenerateApiToken(userDataDir: string): string {
  fs.mkdirSync(userDataDir, { recursive: true });
  const token = crypto.randomBytes(32).toString('hex');
  const tokenPath = getApiTokenPath(userDataDir);
  fs.writeFileSync(tokenPath, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  return token;
}

function safeTokenCompare(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Corpo da requisição excede o limite de 5 MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido no corpo da requisição.'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function parseScope(value: string | null): ViewScope {
  if (value === 'pessoal' || value === 'pj' || value === 'all') return value;
  return 'all';
}

function parseOptionalInt(value: string | null): number | undefined {
  if (value == null || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
}

function timestampSlug(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export interface LocalApiStartOptions {
  db: FriendoDatabase;
  userDataDir: string;
  port?: number;
  strictPort?: boolean;
  onDataChanged?: () => void;
}

export interface LocalApiStatus {
  running: boolean;
  port: number;
  url: string;
  token: string;
}

export class LocalApiServer {
  private server: http.Server | null = null;
  private db: FriendoDatabase | null = null;
  private userDataDir = '';
  private token = '';
  private port = 3488;
  private onDataChanged?: () => void;

  setDatabase(db: FriendoDatabase): void {
    this.db = db;
  }

  setToken(token: string): void {
    this.token = token.trim();
  }

  getStatus(): LocalApiStatus {
    return {
      running: this.server !== null && this.server.listening,
      port: this.port,
      url: `http://127.0.0.1:${this.port}`,
      token: this.token,
    };
  }

  async start(opts: LocalApiStartOptions): Promise<LocalApiStatus & { error?: string }> {
    await this.stop();
    this.db = opts.db;
    this.userDataDir = opts.userDataDir;
    this.token = getOrCreateApiToken(opts.userDataDir);
    this.onDataChanged = opts.onDataChanged;

    const requestedPort = opts.port ?? 3488;
    const maxAttempts = opts.strictPort || requestedPort === 0 ? 1 : 10;

    let lastError: string | undefined;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const candidatePort = requestedPort === 0 ? 0 : requestedPort + attempt;
      try {
        const boundPort = await this.listenOnPort(candidatePort);
        this.port = boundPort;
        return this.getStatus();
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        lastError = err instanceof Error ? err.message : String(err);
        if (code !== 'EADDRINUSE') {
          break;
        }
      }
    }

    this.port = requestedPort;
    return {
      ...this.getStatus(),
      running: false,
      error: lastError ?? 'Não foi possível iniciar o servidor HTTP local.',
    };
  }

  private listenOnPort(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        void this.handleRequest(req, res);
      });

      srv.once('error', (err) => {
        srv.close();
        reject(err);
      });

      // Estritamente 127.0.0.1 (nunca 0.0.0.0)
      srv.listen(port, '127.0.0.1', () => {
        this.server = srv;
        const addr = srv.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve(actualPort);
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  private checkAuth(req: http.IncomingMessage): boolean {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const provided = authHeader.slice('Bearer '.length).trim();
    if (!provided || !this.token) return false;
    return safeTokenCompare(provided, this.token);
  }

  private createBackup(): BackupInfo {
    if (!this.db) throw new Error('Banco de dados indisponível.');
    const backupsDir = path.join(this.userDataDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const fileName = `api-backup-${timestampSlug()}.db`;
    const filePath = path.join(backupsDir, fileName);
    this.db.backupTo(filePath);
    const stat = fs.statSync(filePath);
    return {
      filePath,
      fileName,
      sizeBytes: stat.size,
      createdAt: nowIso(),
    };
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const method = (req.method || 'GET').toUpperCase();
    const url = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    try {
      // Rota pública de saúde
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, {
          ok: true,
          app: 'Friendo Finanças',
          version: '1.0.0',
          time: nowIso(),
        });
        return;
      }

      if (!pathname.startsWith('/api/')) {
        sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' });
        return;
      }

      if (!this.checkAuth(req)) {
        sendJson(res, 401, {
          ok: false,
          error: 'Não autorizado. Informe Authorization: Bearer <token de api-token.txt>.',
        });
        return;
      }

      const db = this.db;
      if (!db) {
        sendJson(res, 503, { ok: false, error: 'Banco de dados ainda não inicializado.' });
        return;
      }

      // GET /api/context
      if (method === 'GET' && pathname === '/api/context') {
        const snapshot = buildCodexContextSnapshot(db);
        sendJson(res, 200, { ok: true, ...snapshot });
        return;
      }

      // GET /api/summary?scope=pessoal|pj|all&month=YYYY-MM
      if (method === 'GET' && pathname === '/api/summary') {
        const scope = parseScope(url.searchParams.get('scope'));
        const month = url.searchParams.get('month') || currentMonthIso();
        const codex = syncCodexFiles(db, {
          userDataDir: this.userDataDir,
          apiUrl: `http://127.0.0.1:${this.port}`,
          apiRunning: true,
          writeShim: false,
          writeFiles: false,
        });
        const dashboard = db.getDashboardData({ scope, month, codex });
        sendJson(res, 200, {
          ok: true,
          scope: dashboard.scope,
          month: dashboard.month,
          asOf: dashboard.asOf,
          summary: dashboard.summary,
          businessOverview: dashboard.businessOverview,
          monthPlan: dashboard.monthPlan,
        });
        return;
      }

      // GET /api/transactions
      if (method === 'GET' && pathname === '/api/transactions') {
        const filter: TxFilterParams = {
          scope: url.searchParams.get('scope') ? parseScope(url.searchParams.get('scope')) : undefined,
          month: url.searchParams.get('month') || undefined,
          from: url.searchParams.get('from') || undefined,
          to: url.searchParams.get('to') || undefined,
          account: url.searchParams.get('account') || undefined,
          category: url.searchParams.get('category') || undefined,
          type: url.searchParams.get('type') || undefined,
          status: url.searchParams.get('status') || undefined,
          origin: url.searchParams.get('origin') || undefined,
          invoiceMonth: url.searchParams.get('invoiceMonth') || undefined,
          onlyInstallments: url.searchParams.get('onlyInstallments') === 'true' || undefined,
          search: url.searchParams.get('search') || undefined,
          limit: parseOptionalInt(url.searchParams.get('limit')),
          offset: parseOptionalInt(url.searchParams.get('offset')),
        };
        const result = db.listTransactions(filter);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      // POST /api/transactions (single ou batch)
      if (method === 'POST' && pathname === '/api/transactions') {
        const body = await readJsonBody(req);
        if (Array.isArray(body) || (body && typeof body === 'object' && Array.isArray((body as Record<string, unknown>).transactions))) {
          const items = (
            Array.isArray(body) ? body : (body as { transactions: CreateTxInput[] }).transactions
          ) as CreateTxInput[];
          const defaultAccount =
            !Array.isArray(body) && typeof (body as Record<string, unknown>).defaultAccountSlug === 'string'
              ? ((body as Record<string, unknown>).defaultAccountSlug as string)
              : undefined;

          let created = 0;
          let duplicates = 0;
          let matched = 0;
          const results: unknown[] = [];

          for (const item of items) {
            const txRes = db.createTransaction({
              ...item,
              account: item.account ?? defaultAccount ?? '',
              origin: item.origin ?? 'codex',
            });
            if (txRes.status === 'criado') created += txRes.createdCount;
            else if (txRes.status === 'duplicado') duplicates += 1;
            else if (txRes.status === 'ja_no_extrato') matched += 1;
            results.push(txRes);
          }

          this.onDataChanged?.();
          sendJson(res, 200, {
            ok: true,
            batch: true,
            total: items.length,
            created,
            duplicates,
            matched,
            results,
          });
          return;
        }

        const input = body as CreateTxInput;
        const result = db.createTransaction({
          ...input,
          origin: input.origin ?? 'codex',
        });
        this.onDataChanged?.();
        sendJson(res, result.status === 'criado' ? 201 : 200, { ok: true, ...result });
        return;
      }

      // PATCH /api/transactions/:id
      const patchMatch = pathname.match(/^\/api\/transactions\/(\d+)$/);
      if (method === 'PATCH' && patchMatch) {
        const id = Number(patchMatch[1]);
        const patch = (await readJsonBody(req)) as UpdateTxInput;
        const updated = db.updateTransaction(id, patch);
        this.onDataChanged?.();
        sendJson(res, 200, { ok: true, ...updated });
        return;
      }

      // POST /api/cards/pay-invoice
      if (method === 'POST' && pathname === '/api/cards/pay-invoice') {
        const input = (await readJsonBody(req)) as PayInvoiceInput;
        const result = db.payCardInvoice(input);
        this.onDataChanged?.();
        sendJson(res, result.status === 'criado' ? 201 : 200, { ok: true, ...result });
        return;
      }

      // GET /api/review
      if (method === 'GET' && pathname === '/api/review') {
        const scope = url.searchParams.get('scope') ? parseScope(url.searchParams.get('scope')) : undefined;
        const limit = parseOptionalInt(url.searchParams.get('limit'));
        const result = db.reviewQueue(scope, limit);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      // POST /api/backup
      if (method === 'POST' && pathname === '/api/backup') {
        const backup = this.createBackup();
        sendJson(res, 200, { ok: true, backup });
        return;
      }

      sendJson(res, 404, { ok: false, error: `Endpoint não encontrado: ${method} ${pathname}` });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isClientErr = /obrigat|inválid|não encontrad|excede|JSON/i.test(message);
      sendJson(res, isClientErr ? 400 : 500, { ok: false, error: message });
    }
  }
}

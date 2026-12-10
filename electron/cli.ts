// CLI standalone (friendo-cli) do Friendo Finanças — opera diretamente no banco SQLite local,
// funcionando mesmo com o aplicativo desktop fechado.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  BackupInfo,
  CreateTxInput,
  PayInvoiceInput,
  UpdateTxInput,
  ViewScope,
} from '../src/shared/types';
import { currentMonthIso, nowIso } from '../src/shared/format';
import { FriendoDatabase } from './db/database';
import { buildCodexContextSnapshot, syncCodexFiles } from './integrations/codex-prompt';

const MAX_AUTO_CLI_BACKUPS = 20;

export function resolveCliDbPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.FRIENDO_DB_PATH && env.FRIENDO_DB_PATH.trim()) {
    return path.resolve(env.FRIENDO_DB_PATH.trim());
  }
  const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Friendo Finanças', 'financas.db');
}

function timestampSlug(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function createCliAutoBackup(db: FriendoDatabase, reason: string): BackupInfo {
  const dbDir = path.dirname(db.getPath());
  const backupsDir = path.join(dbDir, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const safeReason = reason.replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'write';
  const fileName = `auto-cli-${timestampSlug()}-${safeReason}.db`;
  const filePath = path.join(backupsDir, fileName);
  db.backupTo(filePath);
  const stat = fs.statSync(filePath);

  // Mantém os últimos MAX_AUTO_CLI_BACKUPS backups automáticos da CLI
  try {
    const entries = fs
      .readdirSync(backupsDir)
      .filter((name) => name.startsWith('auto-cli-') && name.endsWith('.db'))
      .map((name) => {
        const full = path.join(backupsDir, name);
        return { name, full, mtimeMs: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const stale of entries.slice(MAX_AUTO_CLI_BACKUPS)) {
      try {
        fs.unlinkSync(stale.full);
      } catch {
        // ignora
      }
    }
  } catch {
    // ignora erro de limpeza
  }

  return {
    filePath,
    fileName,
    sizeBytes: stat.size,
    createdAt: nowIso(),
  };
}

function parseFlags(args: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token.startsWith('--')) {
      const body = token.slice(2);
      const eqIdx = body.indexOf('=');
      if (eqIdx !== -1) {
        flags[body.slice(0, eqIdx)] = body.slice(eqIdx + 1);
      } else {
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[body] = next;
          i += 1;
        } else {
          flags[body] = true;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}

function readJsonInput(fileOrJson: string | undefined): { rawText: string; parsed: unknown } {
  if (!fileOrJson || !fileOrJson.trim()) {
    throw new Error('Informe o caminho do arquivo JSON (ou JSON inline).');
  }
  const trimmed = fileOrJson.trim();
  let rawText: string;
  if (fs.existsSync(trimmed) && fs.statSync(trimmed).isFile()) {
    rawText = fs.readFileSync(trimmed, 'utf8');
  } else if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    rawText = trimmed;
  } else {
    throw new Error(`Arquivo JSON não encontrado: ${trimmed}`);
  }
  const cleanText = rawText.replace(/^\uFEFF/, '').trim();
  try {
    return { rawText: cleanText, parsed: JSON.parse(cleanText) };
  } catch (err) {
    throw new Error(`JSON inválido: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function parseScope(value: unknown, fallback: ViewScope = 'all'): ViewScope {
  if (value === 'pessoal' || value === 'pj' || value === 'all') return value;
  return fallback;
}

function buildHelpPayload(): Record<string, unknown> {
  return {
    ok: true,
    app: 'Friendo Finanças CLI',
    usage: 'friendo-cli <comando> [argumentos] [opções]',
    commands: {
      context: 'Exibe perfil, contas, cartões e categorias configuradas',
      summary: 'Resumo financeiro: friendo-cli summary [--scope pessoal|pj|all] [--month YYYY-MM]',
      record: 'Grava 1 lançamento: friendo-cli record <arquivo.json>',
      'record-batch': 'Grava lote de lançamentos: friendo-cli record-batch <arquivo.json> [--dry-run]',
      'pay-invoice': 'Registra pagamento de fatura: friendo-cli pay-invoice <arquivo.json>',
      import: 'Importa OFX/CSV/JSON: friendo-cli import <arquivo> --account <slug> [--commit]',
      review: 'Lista fila de revisão: friendo-cli review [--scope pessoal|pj|all] [--limit N]',
      update: 'Atualiza um lançamento: friendo-cli update <id> <arquivo.json>',
      backup: 'Cria backup consistente do SQLite: friendo-cli backup [--out <caminho.db>]',
      help: 'Exibe esta ajuda',
    },
  };
}

export async function runCli(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ exitCode: number; output: unknown }> {
  const [commandRaw, ...rest] = argv;
  const command = (commandRaw || 'help').trim().toLowerCase();

  if (command === 'help' || command === '--help' || command === '-h') {
    return { exitCode: 0, output: buildHelpPayload() };
  }

  const dbPath = resolveCliDbPath(env);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new FriendoDatabase(dbPath);
  const { positional, flags } = parseFlags(rest);

  try {
    switch (command) {
      case 'context': {
        const snapshot = buildCodexContextSnapshot(db);
        return {
          exitCode: 0,
          output: {
            ok: true,
            dbPath,
            ...snapshot,
          },
        };
      }

      case 'summary': {
        const scope = parseScope(flags.scope, 'all');
        const month = typeof flags.month === 'string' && /^\d{4}-\d{2}$/.test(flags.month)
          ? flags.month
          : currentMonthIso();
        const profile = db.getProfile();
        const codex = syncCodexFiles(db, {
          userDataDir: path.dirname(dbPath),
          apiUrl: `http://127.0.0.1:${profile.localApiPort || 3488}`,
          apiRunning: false,
          writeShim: false,
          writeFiles: false,
        });
        const dashboard = db.getDashboardData({ scope, month, codex });
        return {
          exitCode: 0,
          output: {
            ok: true,
            scope: dashboard.scope,
            month: dashboard.month,
            asOf: dashboard.asOf,
            summary: dashboard.summary,
            businessOverview: dashboard.businessOverview,
            monthPlan: dashboard.monthPlan,
            bills: {
              totalCents: dashboard.bills.totalCents,
              paidCents: dashboard.bills.paidCents,
              pendingCents: dashboard.bills.pendingCents,
              pendingCount: dashboard.bills.pending.length,
            },
            budgets: {
              totalLimitCents: dashboard.budgets.totalLimitCents,
              totalSpentCents: dashboard.budgets.totalSpentCents,
            },
          },
        };
      }

      case 'record': {
        const { parsed } = readJsonInput(positional[0]);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('O arquivo para record deve conter um objeto JSON de lançamento.');
        }
        const backup = createCliAutoBackup(db, 'record');
        const input = parsed as CreateTxInput;
        const result = db.createTransaction({
          ...input,
          origin: input.origin ?? 'codex',
        });
        return {
          exitCode: 0,
          output: {
            ok: true,
            backupPath: backup.filePath,
            ...result,
          },
        };
      }

      case 'record-batch': {
        const { rawText, parsed } = readJsonInput(positional[0]);
        const dryRun = Boolean(flags['dry-run'] || flags.dryRun);
        const defaultAccountSlug =
          typeof flags.account === 'string'
            ? flags.account
            : !Array.isArray(parsed) && parsed && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>).defaultAccountSlug === 'string'
              ? ((parsed as Record<string, unknown>).defaultAccountSlug as string)
              : undefined;

        if (dryRun) {
          const preview = db.previewImportAiJson({ jsonText: rawText, defaultAccountSlug });
          return {
            exitCode: 0,
            output: {
              ok: true,
              dryRun: true,
              ...preview,
            },
          };
        }

        const items = Array.isArray(parsed)
          ? (parsed as CreateTxInput[])
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).transactions)
            ? ((parsed as { transactions: CreateTxInput[] }).transactions)
            : null;

        if (!items) {
          throw new Error('O arquivo para record-batch deve ser um array JSON ou objeto { "transactions": [...] }.');
        }

        const backup = createCliAutoBackup(db, 'batch');
        let created = 0;
        let duplicates = 0;
        let matched = 0;
        const results: unknown[] = [];

        for (const item of items) {
          const res = db.createTransaction({
            ...item,
            account: item.account ?? defaultAccountSlug ?? '',
            origin: item.origin ?? 'codex',
          });
          if (res.status === 'criado') created += res.createdCount;
          else if (res.status === 'duplicado') duplicates += 1;
          else if (res.status === 'ja_no_extrato') matched += 1;
          results.push(res);
        }

        return {
          exitCode: 0,
          output: {
            ok: true,
            dryRun: false,
            backupPath: backup.filePath,
            total: items.length,
            created,
            duplicates,
            matched,
            results,
          },
        };
      }

      case 'pay-invoice': {
        const { parsed } = readJsonInput(positional[0]);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('O arquivo para pay-invoice deve conter um objeto JSON com cardAccount, paymentAccount, invoiceMonth, amountCents e date.');
        }
        const backup = createCliAutoBackup(db, 'pay-invoice');
        const result = db.payCardInvoice(parsed as PayInvoiceInput);
        return {
          exitCode: 0,
          output: {
            ok: true,
            backupPath: backup.filePath,
            ...result,
          },
        };
      }

      case 'import': {
        const filePath = positional[0];
        if (!filePath || !fs.existsSync(filePath)) {
          throw new Error(`Arquivo de importação não encontrado: ${filePath ?? '(não informado)'}`);
        }
        const accountSlug = typeof flags.account === 'string' ? flags.account.trim() : '';
        const commit = Boolean(flags.commit);
        const ext = path.extname(filePath).toLowerCase();

        if (ext === '.json') {
          const jsonText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
          if (commit) {
            const backup = createCliAutoBackup(db, 'import-json');
            const res = db.commitImportAiJson({ jsonText, defaultAccountSlug: accountSlug || undefined });
            return {
              exitCode: 0,
              output: { ok: true, backupPath: backup.filePath, ...res },
            };
          }
          const preview = db.previewImportAiJson({ jsonText, defaultAccountSlug: accountSlug || undefined });
          return { exitCode: 0, output: { ok: true, ...preview } };
        }

        if (!accountSlug) {
          throw new Error('Informe --account <slug-da-conta> ao importar arquivos OFX ou CSV.');
        }

        const contentBase64 = fs.readFileSync(filePath).toString('base64');
        const fileName = path.basename(filePath);

        if (commit) {
          const backup = createCliAutoBackup(db, 'import-file');
          const res = db.commitImportFile({ fileName, contentBase64, accountSlug });
          return {
            exitCode: 0,
            output: { ok: true, backupPath: backup.filePath, ...res },
          };
        }

        const preview = db.previewImportFile({ fileName, contentBase64, accountSlug });
        return { exitCode: 0, output: { ok: true, ...preview } };
      }

      case 'review': {
        const scope = flags.scope ? parseScope(flags.scope, 'all') : undefined;
        const limit = typeof flags.limit === 'string' && Number.isFinite(Number(flags.limit))
          ? Math.max(1, Math.trunc(Number(flags.limit)))
          : undefined;
        const result = db.reviewQueue(scope, limit);
        return {
          exitCode: 0,
          output: {
            ok: true,
            ...result,
          },
        };
      }

      case 'update': {
        const idRaw = positional[0];
        const id = Number(idRaw);
        if (!idRaw || !Number.isInteger(id) || id <= 0) {
          throw new Error('Informe um ID numérico válido de lançamento: friendo-cli update <id> <arquivo.json>');
        }
        const { parsed } = readJsonInput(positional[1]);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('O patch de update deve ser um objeto JSON.');
        }
        const backup = createCliAutoBackup(db, 'update');
        const result = db.updateTransaction(id, parsed as UpdateTxInput);
        return {
          exitCode: 0,
          output: {
            ok: true,
            backupPath: backup.filePath,
            ...result,
          },
        };
      }

      case 'backup': {
        const outFlag = typeof flags.out === 'string' && flags.out.trim() ? path.resolve(flags.out.trim()) : null;
        let destPath: string;
        if (outFlag) {
          fs.mkdirSync(path.dirname(outFlag), { recursive: true });
          destPath = outFlag;
        } else {
          const backupsDir = path.join(path.dirname(dbPath), 'backups');
          fs.mkdirSync(backupsDir, { recursive: true });
          destPath = path.join(backupsDir, `manual-cli-${timestampSlug()}.db`);
        }
        db.backupTo(destPath);
        const stat = fs.statSync(destPath);
        const backup: BackupInfo = {
          filePath: destPath,
          fileName: path.basename(destPath),
          sizeBytes: stat.size,
          createdAt: nowIso(),
        };
        return {
          exitCode: 0,
          output: {
            ok: true,
            backup,
          },
        };
      }

      default:
        return {
          exitCode: 1,
          output: {
            ok: false,
            error: `Comando desconhecido: "${command}". Use "friendo-cli help" para ver os comandos disponíveis.`,
          },
        };
    }
  } catch (err) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      },
    };
  } finally {
    db.close();
  }
}

const isDirectExecution =
  !process.env.VITEST &&
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module;

if (isDirectExecution) {
  runCli(process.argv.slice(2))
    .then(({ exitCode, output }) => {
      process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
      process.exit(exitCode);
    })
    .catch((err) => {
      process.stdout.write(
        `${JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }, null, 2)}\n`,
      );
      process.exit(1);
    });
}

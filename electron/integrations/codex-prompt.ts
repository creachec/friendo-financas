// Gerador dinâmico de guia, contexto JSON, shim CLI e prompt pronto para Antigravity no Windows.
// Todo o conteúdo é construído a partir das contas e cartões reais configurados pelo próprio usuário.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AccountView,
  CodexIntegrationInfo,
  CreditCardSummary,
} from '../../src/shared/types';
import { money, nowIso } from '../../src/shared/format';
import type { FriendoDatabase } from '../db/database';

export const CODEX_GUIDE_FILENAME = 'GUIA-ANTIGRAVITY.md';
export const CODEX_CONTEXT_FILENAME = 'contexto-atual.json';

export function getUserCliBinDir(): string {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'FriendoFinancas', 'bin');
}

export function getUserCliShimPath(binDir?: string): string {
  return path.join(binDir ?? getUserCliBinDir(), 'friendo-cli.cmd');
}

export interface CliShimOptions {
  binDir?: string;
  appExePath?: string;
  cliScriptPath?: string;
  isPackaged?: boolean;
}

export function ensureCliShim(opts: CliShimOptions = {}): string {
  const binDir = opts.binDir ?? getUserCliBinDir();
  const shimPath = getUserCliShimPath(binDir);
  fs.mkdirSync(binDir, { recursive: true });

  const cliScript =
    opts.cliScriptPath ??
    (opts.isPackaged
      ? path.join(process.resourcesPath || path.dirname(process.execPath), 'cli', 'cli.cjs')
      : path.resolve(__dirname, 'cli.cjs'));

  let content: string;
  if (opts.isPackaged && opts.appExePath) {
    content = [
      '@echo off',
      'setlocal',
      'chcp 65001 >nul 2>nul',
      'set "NODE_NO_WARNINGS=1"',
      'set "ELECTRON_RUN_AS_NODE=1"',
      `"${opts.appExePath}" "${cliScript}" %*`,
      'exit /b %ERRORLEVEL%',
      '',
    ].join('\r\n');
  } else {
    content = [
      '@echo off',
      'setlocal',
      'chcp 65001 >nul 2>nul',
      'set "NODE_NO_WARNINGS=1"',
      'where node >nul 2>nul',
      'if %ERRORLEVEL%==0 (',
      `  node "${cliScript}" %*`,
      '  exit /b %ERRORLEVEL%',
      ')',
      opts.appExePath
        ? `set "ELECTRON_RUN_AS_NODE=1"\r\n"${opts.appExePath}" "${cliScript}" %*\r\nexit /b %ERRORLEVEL%`
        : 'echo [Friendo Financas] Node.js nao encontrado no PATH. 1>&2\r\nexit /b 1',
      '',
    ].join('\r\n');
  }

  try {
    const existing = fs.existsSync(shimPath) ? fs.readFileSync(shimPath, 'utf8') : '';
    if (existing !== content) {
      fs.writeFileSync(shimPath, content, 'utf8');
    }
  } catch {
    // Não falha inicialização se pasta do usuário estiver temporariamente bloqueada
  }

  return shimPath;
}

function normalizeWinPathEntry(entry: string): string {
  return entry.trim().replace(/^"+|"+$/g, '').replace(/[\\/]+$/, '').toLowerCase();
}

const cliPathCheckCache = new Map<string, boolean>();

export function invalidateCliPathCache(binDir?: string): void {
  if (binDir) {
    cliPathCheckCache.delete(normalizeWinPathEntry(binDir));
  } else {
    cliPathCheckCache.clear();
  }
}

export function isCliInUserPath(binDir?: string, opts?: { forceRefresh?: boolean }): boolean {
  const target = normalizeWinPathEntry(binDir ?? getUserCliBinDir());
  if (!opts?.forceRefresh && cliPathCheckCache.has(target)) {
    return cliPathCheckCache.get(target)!;
  }

  const currentEnvPath = process.env.PATH || process.env.Path || '';
  const entries = currentEnvPath.split(';').map(normalizeWinPathEntry).filter(Boolean);
  if (entries.includes(target)) {
    cliPathCheckCache.set(target, true);
    return true;
  }

  if (process.platform === 'win32') {
    try {
      const userPath = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "[Environment]::GetEnvironmentVariable('Path', 'User')",
        ],
        { encoding: 'utf8', timeout: 4000, windowsHide: true },
      ).trim();
      const userEntries = userPath.split(';').map(normalizeWinPathEntry).filter(Boolean);
      const found = userEntries.includes(target);
      cliPathCheckCache.set(target, found);
      return found;
    } catch {
      // ignora erro de consulta ao registro
    }
  }

  cliPathCheckCache.set(target, false);
  return false;
}

/**
 * Adiciona %LOCALAPPDATA%\FriendoFinancas\bin ao PATH do usuário (HKCU) de forma segura,
 * sem nunca truncar o PATH (usa .NET [Environment]::SetEnvironmentVariable em vez de setx).
 */
export function ensureCliInUserPath(opts: CliShimOptions = {}): { ok: boolean; message: string } {
  const binDir = opts.binDir ?? getUserCliBinDir();
  const shimPath = ensureCliShim({ ...opts, binDir });

  if (process.platform !== 'win32') {
    return { ok: true, message: `Shim gerado em ${shimPath}.` };
  }

  try {
    const currentUserPath = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "[Environment]::GetEnvironmentVariable('Path', 'User')",
      ],
      { encoding: 'utf8', timeout: 5000, windowsHide: true },
    ).trim();

    const normalizedTarget = normalizeWinPathEntry(binDir);
    const parts = currentUserPath
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean);

    const alreadyPresent = parts.some((p) => normalizeWinPathEntry(p) === normalizedTarget);
    if (!alreadyPresent) {
      const nextPath = [...parts, binDir].join(';');
      const escaped = nextPath.replace(/'/g, "''");
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `[Environment]::SetEnvironmentVariable('Path', '${escaped}', 'User')`,
        ],
        { encoding: 'utf8', timeout: 5000, windowsHide: true },
      );
    }

    // Atualiza o PATH do processo atual para refletir imediatamente na interface
    const procParts = (process.env.PATH || '').split(';').filter(Boolean);
    if (!procParts.some((p) => normalizeWinPathEntry(p) === normalizedTarget)) {
      process.env.PATH = [...procParts, binDir].join(';');
    }
    invalidateCliPathCache(binDir);
    cliPathCheckCache.set(normalizedTarget, true);

    return {
      ok: true,
      message: alreadyPresent
        ? `O comando friendo-cli já estava disponível no PATH do usuário (${binDir}).`
        : `Comando friendo-cli adicionado ao PATH do usuário (${binDir}). Reabra o terminal ou o Antigravity se ele já estava aberto.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Não foi possível atualizar o PATH automaticamente: ${err instanceof Error ? err.message : String(err)}. Você pode usar o caminho completo: "${shimPath}".`,
    };
  }
}

export interface CodexContextSnapshot {
  app: string;
  generatedAt: string;
  profile: {
    userName: string;
    companyName: string;
    enableBusiness: boolean;
    defaultScope: string;
  };
  accounts: Array<{
    id: number;
    slug: string;
    name: string;
    owner: 'pessoal' | 'pj';
    kind: AccountView['kind'];
    institutionSlug: string;
    balanceCents: number;
    lastFour: string | null;
    closingDay: number | null;
    dueDay: number | null;
    creditLimitCents: number | null;
  }>;
  creditCards: Array<{
    accountId: number;
    slug: string;
    name: string;
    owner: 'pessoal' | 'pj';
    cardBrand: CreditCardSummary['cardBrand'];
    lastFour: string | null;
    closingDay: number;
    dueDay: number;
    bestPurchaseDay: number;
    paymentAccountName: string | null;
    limitTotalCents: number;
    limitUsedCents: number;
    limitAvailableCents: number;
    currentInvoiceMonth: string;
    currentInvoiceRemainingCents: number;
  }>;
  categories: Array<{
    slug: string;
    name: string;
    kind: string;
    scope: string;
  }>;
}

export function buildCodexContextSnapshot(db: FriendoDatabase): CodexContextSnapshot {
  const profile = db.getProfile();
  const accounts = db.listAccounts('all', false);
  const creditCards = db.listCreditCards('all');
  const categories = db.listCategories();

  return {
    app: 'Friendo Finanças',
    generatedAt: nowIso(),
    profile: {
      userName: profile.userName,
      companyName: profile.companyName,
      enableBusiness: profile.enableBusiness,
      defaultScope: profile.defaultScope,
    },
    accounts: accounts.map((a) => ({
      id: a.id,
      slug: a.slug,
      name: a.name,
      owner: a.owner,
      kind: a.kind,
      institutionSlug: a.institutionSlug,
      balanceCents: a.balanceCents,
      lastFour: a.lastFour,
      closingDay: a.closingDay,
      dueDay: a.dueDay,
      creditLimitCents: a.creditLimitCents,
    })),
    creditCards: creditCards.map((c) => ({
      accountId: c.accountId,
      slug: c.slug,
      name: c.name,
      owner: c.owner,
      cardBrand: c.cardBrand,
      lastFour: c.lastFour,
      closingDay: c.closingDay,
      dueDay: c.dueDay,
      bestPurchaseDay: c.bestPurchaseDay,
      paymentAccountName: c.paymentAccountName,
      limitTotalCents: c.limitTotalCents,
      limitUsedCents: c.limitUsedCents,
      limitAvailableCents: c.limitAvailableCents,
      currentInvoiceMonth: c.currentInvoice.month,
      currentInvoiceRemainingCents: c.currentInvoice.remainingCents,
    })),
    categories: categories.map((cat) => ({
      slug: cat.slug,
      name: cat.name,
      kind: cat.kind,
      scope: cat.scope,
    })),
  };
}

function formatKindPt(kind: AccountView['kind']): string {
  switch (kind) {
    case 'conta_corrente':
      return 'Conta corrente';
    case 'poupanca':
      return 'Poupança';
    case 'carteira_digital':
      return 'Carteira digital';
    case 'dinheiro':
      return 'Dinheiro em espécie';
    case 'beneficios':
      return 'Benefícios (VA/VR)';
    case 'cartao_credito':
      return 'Cartão de crédito';
  }
}

export function buildReadyPrompt(
  db: FriendoDatabase,
  opts: {
    cliCommand: string;
    apiUrl: string;
    guideFilePath: string;
    contextFilePath: string;
  },
): string {
  const profile = db.getProfile();
  const accounts = db.listAccounts('all', false);
  const bankAccounts = accounts.filter((a) => a.kind !== 'cartao_credito');
  const cards = db.listCreditCards('all');

  const ownerLabel = (owner: 'pessoal' | 'pj'): string => (owner === 'pj' ? 'PJ' : 'PF');

  const accountsLines =
    bankAccounts.length > 0
      ? bankAccounts
          .map(
            (a) =>
              `- \`${a.slug}\` — **${a.name}** (${ownerLabel(a.owner)} · ${formatKindPt(a.kind)})`,
          )
          .join('\n')
      : '- *(nenhuma conta bancária cadastrada ainda — consulte `friendo-cli context` após concluir o cadastro)*';

  const cardsLines =
    cards.length > 0
      ? cards
          .map((c) => {
            const finalText = c.lastFour ? `final ${c.lastFour}` : 'sem final informado';
            const brandText = c.cardBrand ? c.cardBrand.toUpperCase() : 'Cartão';
            const payText = c.paymentAccountName ? ` · paga por ${c.paymentAccountName}` : '';
            return `- \`${c.slug}\` — **${c.name}** (${ownerLabel(c.owner)} · ${brandText} · ${finalText} · fecha dia ${c.closingDay}, vence dia ${c.dueDay} · limite ${money(c.limitTotalCents)}${payText})`;
          })
          .join('\n')
      : '- *(nenhum cartão de crédito cadastrado ainda)*';

  const headerIdentity = profile.companyName
    ? `${profile.userName || 'Titular'} (PF) e ${profile.companyName} (PJ)`
    : profile.userName || 'este computador';

  return [
    `# Assistente Financeiro Local — Friendo Finanças (Antigravity)`,
    ``,
    `Você está atuando no **Antigravity** operando o aplicativo desktop **Friendo Finanças** instalado localmente neste PC Windows (titular: ${headerIdentity}).`,
    `Seu papel é ler prints, comprovantes, faturas, extratos OFX/CSV ou mensagens do usuário e registrar tudo com precisão usando a CLI local **\`${opts.cliCommand}\`** no terminal PowerShell/CMD (funciona mesmo com o aplicativo fechado e faz backup automático antes de gravar).`,
    ``,
    `## Contas configuradas atualmente`,
    accountsLines,
    ``,
    `## Cartões de crédito configurados atualmente`,
    cardsLines,
    ``,
    `> Sempre que precisar confirmar slugs, categorias disponíveis ou limites atualizados, rode \`${opts.cliCommand} context\` ou leia \`${opts.contextFilePath}\`.`,
    ``,
    `## Comandos oficiais (\`${opts.cliCommand}\`)`,
    `- \`${opts.cliCommand} context\` — lista perfil, contas, cartões e categorias configuradas.`,
    `- \`${opts.cliCommand} summary --scope all\` — resumo do mês atual (aceita \`--scope pessoal|pj|all\` e \`--month YYYY-MM\`).`,
    `- \`${opts.cliCommand} record <arquivo.json>\` — registra 1 lançamento (despesa, receita, transferência, retirada ou compra parcelada no cartão).`,
    `- \`${opts.cliCommand} record-batch <arquivo.json>\` — registra vários lançamentos de uma vez (use \`--dry-run\` para conferir antes).`,
    `- \`${opts.cliCommand} pay-invoice <arquivo.json>\` — registra pagamento total ou parcial de fatura de cartão **sem duplicar despesa**.`,
    `- \`${opts.cliCommand} import <arquivo.ofx|csv> --account <slug> --commit\` — importa extrato bancário (sem \`--commit\` mostra prévia).`,
    `- \`${opts.cliCommand} review\` — lista lançamentos pendentes de revisão.`,
    `- \`${opts.cliCommand} update <id> <arquivo.json>\` — corrige categoria, data, tipo, notas ou confirma um lançamento.`,
    `- \`${opts.cliCommand} backup\` — gera backup consistente do banco SQLite imediatamente.`,
    ``,
    `*(Fallback opcional com o app aberto: API local somente em \`${opts.apiUrl}\` com header \`Authorization: Bearer <token de api-token.txt>\`.)*`,
    ``,
    `## Exemplos de JSON`,
    `**Compra parcelada no cartão (6x de R$ 150,00 = R$ 900,00):**`,
    '```json',
    JSON.stringify(
      {
        account: cards[0]?.slug ?? 'slug-do-cartao',
        amountCents: -90000,
        date: '2026-04-10',
        type: 'despesa',
        merchant: 'Loja Exemplo',
        description: 'Compra parcelada',
        category: 'compras-online',
        installmentsCount: 6,
        installmentAmountMode: 'total',
        externalRef: 'antigravity:2026-04-10:cartao:90000:loja-exemplo-6x',
      },
      null,
      2,
    ),
    '```',
    ``,
    `**Pagamento de fatura (total ou parcial):**`,
    '```json',
    JSON.stringify(
      {
        cardAccount: cards[0]?.slug ?? 'slug-do-cartao',
        paymentAccount: bankAccounts[0]?.slug ?? 'slug-da-conta-bancaria',
        invoiceMonth: '2026-05',
        amountCents: 125000,
        date: '2026-05-05',
        externalRef: 'antigravity:fatura:2026-05:125000',
      },
      null,
      2,
    ),
    '```',
    ``,
    `**Retirada / Pró-labore da PJ para conta PF:**`,
    '```json',
    JSON.stringify(
      {
        account: bankAccounts.find((a) => a.owner === 'pj')?.slug ?? 'slug-conta-pj',
        destinationAccount: bankAccounts.find((a) => a.owner === 'pessoal')?.slug ?? 'slug-conta-pf',
        amountCents: -250000,
        date: '2026-04-10',
        type: 'retirada_prolabore',
        description: 'Retirada pró-labore',
        externalRef: 'antigravity:2026-04-10:prolabore:250000',
      },
      null,
      2,
    ),
    '```',
    ``,
    `## Regras obrigatórias`,
    `1. **Privacidade total e veracidade:** todos os dados ficam apenas neste PC. Nunca invente valores, datas, saldos ou parcelas.`,
    `2. **Separação PF vs PJ:** nunca misture despesas pessoais com despesas empresariais. Transferências entre contas próprias usam \`type: "transferencia_interna"\` com \`destinationAccount\`; dinheiro saindo da PJ para a PF usa \`type: "retirada_prolabore"\` com \`destinationAccount\`.`,
    `3. **Cartão de crédito em Nx:** sempre informe \`installmentsCount\` e \`installmentAmountMode\` (\`"total"\` ou \`"per_installment"\`) para compras parceladas — o app calcula as faturas futuras automaticamente.`,
    `4. **Pagamento de fatura sem contagem dupla:** NUNCA registre pagamento de fatura como \`despesa\`; use sempre \`${opts.cliCommand} pay-invoice\`.`,
    `5. **\`externalRef\` obrigatório:** envie um \`externalRef\` determinístico e único em todo lançamento para garantir idempotência.`,
    `6. **Backup automático:** a CLI cria backup automático do SQLite antes de toda escrita; antes de lotes grandes, você também pode rodar \`${opts.cliCommand} backup\`.`,
    `7. **Pergunte só o que for ambíguo:** se conta, valor, data e categoria estiverem claros no comprovante/print, grave e devolva um resumo curto do que foi lançado. Pergunte apenas os campos realmente ambíguos.`,
    `8. **Guia completo:** consulte também \`${opts.guideFilePath}\` sempre que precisar.`,
  ].join('\n');
}

export interface SyncCodexFilesOptions {
  userDataDir: string;
  apiUrl: string;
  apiRunning: boolean;
  binDir?: string;
  appExePath?: string;
  cliScriptPath?: string;
  isPackaged?: boolean;
  writeShim?: boolean;
  writeFiles?: boolean;
}

export function syncCodexFiles(
  db: FriendoDatabase,
  opts: SyncCodexFilesOptions,
): CodexIntegrationInfo {
  const shouldWriteFiles = opts.writeFiles !== false;
  if (shouldWriteFiles) {
    fs.mkdirSync(opts.userDataDir, { recursive: true });
  }

  const cliShimPath =
    opts.writeShim === false
      ? getUserCliShimPath(opts.binDir)
      : ensureCliShim({
          binDir: opts.binDir,
          appExePath: opts.appExePath,
          cliScriptPath: opts.cliScriptPath,
          isPackaged: opts.isPackaged,
        });

  const cliAvailableInPath = isCliInUserPath(opts.binDir);
  const cliCommand = cliAvailableInPath ? 'friendo-cli' : `"${cliShimPath}"`;

  const guideFilePath = path.join(opts.userDataDir, CODEX_GUIDE_FILENAME);
  const contextFilePath = path.join(opts.userDataDir, CODEX_CONTEXT_FILENAME);

  const snapshot = buildCodexContextSnapshot(db);
  const readyPrompt = buildReadyPrompt(db, {
    cliCommand: 'friendo-cli',
    apiUrl: opts.apiUrl,
    guideFilePath,
    contextFilePath,
  });

  if (shouldWriteFiles) {
    const guideMarkdown = [
      readyPrompt,
      '',
      '---',
      '',
      `## Caminho direto da CLI neste PC`,
      `- Comando no PATH: \`friendo-cli\``,
      `- Caminho do executável shim: \`${cliShimPath}\``,
      `- Arquivo de contexto atualizado: \`${contextFilePath}\``,
      `- API local (quando o app está aberto): \`${opts.apiUrl}\``,
      `- Atualizado em: ${snapshot.generatedAt}`,
      '',
    ].join('\n');

    try {
      fs.writeFileSync(contextFilePath, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.writeFileSync(guideFilePath, guideMarkdown, 'utf8');
    } catch {
      // Evita falha fatal se um editor estiver segurando o arquivo no instante da escrita
    }
  }

  return {
    cliCommand,
    cliAvailableInPath,
    cliShimPath,
    apiUrl: opts.apiUrl,
    apiRunning: opts.apiRunning,
    guideFileName: CODEX_GUIDE_FILENAME,
    contextFileName: CODEX_CONTEXT_FILENAME,
    readyPrompt,
    accountsSummary: snapshot.accounts.map((a) => ({
      slug: a.slug,
      name: a.name,
      owner: a.owner,
      kind: a.kind,
      lastFour: a.lastFour,
    })),
  };
}

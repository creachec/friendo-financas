// Processo principal Electron do Friendo Finanças.
// Gerencia janela principal (tema claro padrão), SQLite local, backups automáticos,
// atualização automática via GitHub Releases, arquivos do Antigravity/CLI e API HTTP local.

import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccountInput,
  AppProfile,
  BackupInfo,
  BillInput,
  CodexIntegrationInfo,
  CreateTxInput,
  GoalInput,
  LoanInput,
  OwnerScope,
  PayInvoiceInput,
  PurchaseSimulationInput,
  SetupWizardPayload,
  TxFilterParams,
  TxType,
  UpdateState,
  UpdateTxInput,
  ViewScope,
} from '../src/shared/types';
import { nowIso, todayIso } from '../src/shared/format';
import { FriendoDatabase } from './db/database';
import {
  AppUpdaterController,
  GITHUB_RELEASES_URL,
} from './integrations/auto-updater';
import {
  CODEX_GUIDE_FILENAME,
  ensureCliInUserPath,
  syncCodexFiles,
} from './integrations/codex-prompt';
import { LocalApiServer, regenerateApiToken } from './integrations/local-api';

const MAX_AUTO_BACKUPS = 15;

app.setName('Friendo Finanças');

let mainWindow: BrowserWindow | null = null;
let db!: FriendoDatabase;
let userDataDir = '';
let dbPath = '';
const localApi = new LocalApiServer();

let updaterController: AppUpdaterController | null = null;
let cachedCodexInfo: CodexIntegrationInfo | null = null;
let isShuttingDown = false;

function resolvePaths(): { userData: string; database: string } {
  if (process.env.FRIENDO_DB_PATH && process.env.FRIENDO_DB_PATH.trim()) {
    const resolvedDb = path.resolve(process.env.FRIENDO_DB_PATH.trim());
    const resolvedUserData = process.env.FRIENDO_USER_DATA_DIR
      ? path.resolve(process.env.FRIENDO_USER_DATA_DIR)
      : path.dirname(resolvedDb);
    return { userData: resolvedUserData, database: resolvedDb };
  }
  const resolvedUserData = process.env.FRIENDO_USER_DATA_DIR
    ? path.resolve(process.env.FRIENDO_USER_DATA_DIR)
    : app.getPath('userData');
  return {
    userData: resolvedUserData,
    database: path.join(resolvedUserData, 'financas.db'),
  };
}

function resolveAppIcon(): string | undefined {
  const candidates = [
    path.join(__dirname, '../build/icon.ico'),
    path.join(__dirname, '../build/icon.png'),
    path.join(process.resourcesPath || '', 'build/icon.ico'),
    path.join(process.resourcesPath || '', 'icon.ico'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function getBackupsDir(): string {
  const dir = path.join(userDataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function timestampSlug(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function createAutoBackup(reason: 'startup' | 'quit' | 'restore-safety'): BackupInfo | null {
  try {
    const backupsDir = getBackupsDir();
    const fileName = `auto-${timestampSlug()}-${reason}.db`;
    const filePath = path.join(backupsDir, fileName);
    db.backupTo(filePath);
    const stat = fs.statSync(filePath);

    // Mantém apenas os últimos 15 backups automáticos do aplicativo
    const autoFiles = fs
      .readdirSync(backupsDir)
      .filter((name) => name.startsWith('auto-') && !name.startsWith('auto-cli-') && name.endsWith('.db'))
      .map((name) => {
        const full = path.join(backupsDir, name);
        return { full, mtimeMs: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (const stale of autoFiles.slice(MAX_AUTO_BACKUPS)) {
      try {
        fs.unlinkSync(stale.full);
      } catch {
        // ignora erro de remoção
      }
    }

    return {
      filePath,
      fileName,
      sizeBytes: stat.size,
      createdAt: nowIso(),
    };
  } catch (err) {
    console.warn(`[Friendo Finanças] Falha no backup automático (${reason}):`, err);
    return null;
  }
}

function listBackups(): BackupInfo[] {
  const backupsDir = getBackupsDir();
  try {
    return fs
      .readdirSync(backupsDir)
      .filter((name) => name.endsWith('.db'))
      .map((name) => {
        const filePath = path.join(backupsDir, name);
        const stat = fs.statSync(filePath);
        return {
          filePath,
          fileName: name,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

function getCliShimRuntimeOpts() {
  const isPackaged = app.isPackaged;
  const cliScriptPath = isPackaged
    ? path.join(process.resourcesPath, 'cli', 'cli.cjs')
    : path.join(__dirname, 'cli.cjs');
  return {
    appExePath: isPackaged ? process.execPath : undefined,
    cliScriptPath,
    isPackaged,
    writeShim: process.env.FRIENDO_ALLOW_MULTI !== '1',
  };
}

function refreshCodexFiles(): CodexIntegrationInfo {
  const apiStatus = localApi.getStatus();
  cachedCodexInfo = syncCodexFiles(db, {
    userDataDir,
    apiUrl: apiStatus.url,
    apiRunning: apiStatus.running,
    ...getCliShimRuntimeOpts(),
  });
  return cachedCodexInfo;
}

function getCachedCodexInfo(): CodexIntegrationInfo {
  if (cachedCodexInfo) return cachedCodexInfo;
  return refreshCodexFiles();
}

function broadcastUpdateState(state: UpdateState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('updater:state', state);
    }
  }
}

function shutdownResourcesSafely(): void {
  if (isShuttingDown) return;
  isShuttingDown = true;
  updaterController?.stop();
  void localApi.stop();
  if (db) {
    createAutoBackup('quit');
    try {
      db.close();
    } catch {
      // ignora erro no encerramento
    }
  }
}

function setupAutoUpdater(): void {
  updaterController = new AppUpdaterController({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    disabled: process.env.FRIENDO_DISABLE_UPDATER === '1',
    onStateChange: (state) => {
      broadcastUpdateState(state);
    },
    onBeforeQuitAndInstall: () => {
      shutdownResourcesSafely();
    },
  });
  updaterController.start();
}

async function startLocalApiIfEnabled(): Promise<void> {
  if (process.env.FRIENDO_DISABLE_API === '1') return;
  try {
    const profile = db.getProfile();
    const envPort = process.env.FRIENDO_PORT ? Number(process.env.FRIENDO_PORT) : NaN;
    const port = Number.isFinite(envPort) && envPort >= 0 ? Math.trunc(envPort) : profile.localApiPort || 3488;
    const status = await localApi.start({
      db,
      userDataDir,
      port,
      onDataChanged: () => {
        refreshCodexFiles();
      },
    });
    if (!status.running && status.error) {
      console.warn('[Friendo Finanças] API HTTP local não iniciada:', status.error);
    }
  } catch (err) {
    console.warn('[Friendo Finanças] Falha ao iniciar API HTTP local:', err);
  }
}

function registerIpcHandlers(): void {
  // Dashboard
  ipcMain.handle('dashboard:get', (_e, params: { scope: ViewScope; month: string }) => {
    const codex = getCachedCodexInfo();
    return db.getDashboardData({
      scope: params.scope,
      month: params.month,
      codex,
    });
  });

  // Perfil e Assistente Inicial
  ipcMain.handle('profile:get', () => db.getProfile());

  ipcMain.handle('profile:update', async (_e, patch: Partial<AppProfile>) => {
    const prev = db.getProfile();
    const updated = db.updateProfile(patch);
    if (patch.localApiPort && patch.localApiPort !== prev.localApiPort && process.env.FRIENDO_DISABLE_API !== '1') {
      await startLocalApiIfEnabled();
    }
    refreshCodexFiles();
    return updated;
  });

  ipcMain.handle('profile:completeSetup', (_e, payload: SetupWizardPayload) => {
    const { profile } = db.completeSetup(payload);
    refreshCodexFiles();
    return { profile };
  });

  // Contas e Cartões
  ipcMain.handle('accounts:list', (_e, scope?: ViewScope) => db.listAccounts(scope));
  ipcMain.handle('accounts:create', (_e, input: AccountInput) => {
    const acc = db.createAccount(input);
    refreshCodexFiles();
    return acc;
  });
  ipcMain.handle('accounts:update', (_e, id: number, patch: Partial<AccountInput> & { archived?: boolean }) => {
    const acc = db.updateAccount(id, patch);
    refreshCodexFiles();
    return acc;
  });
  ipcMain.handle('accounts:remove', (_e, id: number) => {
    const res = db.removeAccount(id);
    if (res.ok) refreshCodexFiles();
    return res;
  });

  ipcMain.handle('cards:getInvoiceDetails', (_e, cardAccountId: number, invoiceMonth: string) =>
    db.getInvoiceDetails(cardAccountId, invoiceMonth),
  );
  ipcMain.handle('cards:payInvoice', (_e, input: PayInvoiceInput) => {
    const res = db.payCardInvoice(input);
    refreshCodexFiles();
    return res;
  });

  // Lançamentos
  ipcMain.handle('transactions:list', (_e, filter: TxFilterParams) => db.listTransactions(filter));
  ipcMain.handle('transactions:create', (_e, input: CreateTxInput) => db.createTransaction(input));
  ipcMain.handle('transactions:update', (_e, id: number, patch: UpdateTxInput) =>
    db.updateTransaction(id, patch),
  );
  ipcMain.handle('transactions:remove', (_e, id: number) => db.removeTransaction(id));
  ipcMain.handle('transactions:exportCsv', async (_e, filter: TxFilterParams) => {
    const saveRes = await dialog.showSaveDialog(mainWindow ?? undefined!, {
      title: 'Exportar lançamentos em CSV',
      defaultPath: `friendo-lancamentos-${todayIso()}.csv`,
      filters: [{ name: 'Planilha CSV', extensions: ['csv'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) {
      return { ok: false, canceled: true };
    }
    const csvContent = db.exportCsv(filter);
    const singleBomCsv = csvContent.startsWith('\uFEFF') ? csvContent : `\uFEFF${csvContent}`;
    fs.writeFileSync(saveRes.filePath, singleBomCsv, 'utf8');
    return { ok: true, filePath: saveRes.filePath };
  });

  // Regras
  ipcMain.handle('rules:list', () => db.listRules());
  ipcMain.handle(
    'rules:create',
    (_e, input: { pattern: string; label?: string; category: string; txType?: TxType | null }) =>
      db.createRule(input),
  );
  ipcMain.handle('rules:remove', (_e, id: number) => db.removeRule(id));

  // Contas fixas
  ipcMain.handle('bills:create', (_e, input: BillInput) => db.createBill(input));
  ipcMain.handle('bills:update', (_e, id: number, patch: Partial<BillInput>) => db.updateBill(id, patch));
  ipcMain.handle(
    'bills:pay',
    (_e, id: number, payload: { month: string; status: 'pago' | 'pendente'; transactionId?: number | null }) =>
      db.payBill(id, payload),
  );
  ipcMain.handle('bills:remove', (_e, id: number) => db.removeBill(id));

  // Orçamentos
  ipcMain.handle(
    'budgets:upsert',
    (_e, input: { owner: OwnerScope; month: string; category: string; limitCents: number; applyDefault?: boolean }) =>
      db.upsertBudget(input),
  );
  ipcMain.handle('budgets:remove', (_e, id: number) => db.removeBudget(id));

  // Metas
  ipcMain.handle('goals:create', (_e, input: GoalInput) => db.createGoal(input));
  ipcMain.handle('goals:update', (_e, id: number, patch: Partial<GoalInput>) => db.updateGoal(id, patch));
  ipcMain.handle('goals:remove', (_e, id: number) => db.removeGoal(id));

  // Empréstimos
  ipcMain.handle('loans:create', (_e, input: LoanInput) => db.createLoan(input));
  ipcMain.handle(
    'loans:update',
    (_e, id: number, patch: Partial<LoanInput> & { settled?: boolean; settledDate?: string | null }) =>
      db.updateLoan(id, patch),
  );
  ipcMain.handle('loans:remove', (_e, id: number) => db.removeLoan(id));

  // Simulador "Posso comprar?"
  ipcMain.handle('simulation:run', (_e, input: PurchaseSimulationInput) => db.runPurchaseSimulation(input));

  // Insights
  ipcMain.handle('insights:dismiss', (_e, id: number, status: 'aceito' | 'ignorado') =>
    db.dismissInsight(id, status),
  );

  // Importação (OFX, CSV e JSON da IA)
  ipcMain.handle(
    'imports:previewFile',
    (_e, payload: { fileName: string; contentBase64: string; accountSlug: string }) =>
      db.previewImportFile(payload),
  );
  ipcMain.handle(
    'imports:commitFile',
    (_e, payload: { fileName: string; contentBase64: string; accountSlug: string }) => {
      const res = db.commitImportFile(payload);
      refreshCodexFiles();
      return res;
    },
  );
  ipcMain.handle(
    'imports:previewAiJson',
    (_e, payload: { jsonText: string; defaultAccountSlug?: string }) => db.previewImportAiJson(payload),
  );
  ipcMain.handle(
    'imports:commitAiJson',
    (_e, payload: { jsonText: string; defaultAccountSlug?: string }) => {
      const res = db.commitImportAiJson(payload);
      refreshCodexFiles();
      return res;
    },
  );

  // Atualização automática via GitHub Releases
  ipcMain.handle('updater:getState', () => {
    if (!updaterController) {
      setupAutoUpdater();
    }
    return updaterController!.getState();
  });

  ipcMain.handle('updater:checkNow', () => {
    if (!updaterController) {
      setupAutoUpdater();
    }
    return updaterController!.checkNow();
  });

  ipcMain.handle('updater:downloadNow', () => {
    if (!updaterController) {
      setupAutoUpdater();
    }
    return updaterController!.downloadNow();
  });

  ipcMain.handle('updater:quitAndInstall', () => {
    if (!updaterController) {
      return { ok: false, error: 'Atualizador não inicializado.' };
    }
    return updaterController.quitAndInstall();
  });

  ipcMain.handle('updater:openReleasesPage', async () => {
    await shell.openExternal(GITHUB_RELEASES_URL);
  });

  // Integração Antigravity CLI + API local
  ipcMain.handle('codex:getInfo', () => refreshCodexFiles());

  ipcMain.handle('codex:regenerateToken', () => {
    const nextToken = regenerateApiToken(userDataDir);
    localApi.setToken(nextToken);
    return refreshCodexFiles();
  });

  ipcMain.handle('codex:exportGuideFile', async () => {
    refreshCodexFiles();
    const guideSource = path.join(userDataDir, CODEX_GUIDE_FILENAME);
    const saveRes = await dialog.showSaveDialog(mainWindow ?? undefined!, {
      title: 'Exportar guia do Antigravity',
      defaultPath: 'GUIA-ANTIGRAVITY-FRIENDO-FINANCAS.md',
      filters: [{ name: 'Arquivo Markdown', extensions: ['md'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) {
      return { ok: false, canceled: true };
    }
    const content = fs.existsSync(guideSource) ? fs.readFileSync(guideSource, 'utf8') : '';
    fs.writeFileSync(saveRes.filePath, content, 'utf8');
    return { ok: true, filePath: saveRes.filePath };
  });

  ipcMain.handle('codex:copyPrompt', () => {
    const info = refreshCodexFiles();
    clipboard.writeText(info.readyPrompt);
    return { ok: true };
  });

  ipcMain.handle('codex:ensureCliInPath', () => {
    const result = ensureCliInUserPath(getCliShimRuntimeOpts());
    refreshCodexFiles();
    return result;
  });

  // Backup e restauração
  ipcMain.handle('backup:createManual', async () => {
    const saveRes = await dialog.showSaveDialog(mainWindow ?? undefined!, {
      title: 'Salvar cópia de segurança do Friendo Finanças',
      defaultPath: `friendo-financas-backup-${todayIso()}.db`,
      filters: [{ name: 'Backup SQLite', extensions: ['db'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return null;
    db.backupTo(saveRes.filePath);
    const stat = fs.statSync(saveRes.filePath);
    return {
      filePath: saveRes.filePath,
      fileName: path.basename(saveRes.filePath),
      sizeBytes: stat.size,
      createdAt: nowIso(),
    } satisfies BackupInfo;
  });

  ipcMain.handle('backup:restoreManual', async () => {
    const openRes = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Selecionar backup do Friendo Finanças (.db)',
      defaultPath: getBackupsDir(),
      properties: ['openFile'],
      filters: [{ name: 'Backup SQLite', extensions: ['db'] }],
    });
    if (openRes.canceled || openRes.filePaths.length === 0) {
      return { ok: false, message: 'Restauração cancelada.' };
    }

    const chosen = openRes.filePaths[0];
    if (!FriendoDatabase.isValidBackupFile(chosen)) {
      return {
        ok: false,
        message: 'O arquivo selecionado não é um backup válido do Friendo Finanças.',
      };
    }

    createAutoBackup('restore-safety');

    try {
      db.close();
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${dbPath}${suffix}`;
        if (fs.existsSync(sidecar)) {
          try {
            fs.unlinkSync(sidecar);
          } catch {
            // ignora
          }
        }
      }
      fs.copyFileSync(chosen, dbPath);
      db = new FriendoDatabase(dbPath);
      localApi.setDatabase(db);
      refreshCodexFiles();
      return {
        ok: true,
        message: `Backup "${path.basename(chosen)}" restaurado com sucesso.`,
      };
    } catch (err) {
      // Tenta reabrir banco para não deixar o app sem instância
      try {
        db = new FriendoDatabase(dbPath);
        localApi.setDatabase(db);
      } catch {
        // ignora
      }
      return {
        ok: false,
        message: `Erro ao restaurar backup: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  });

  ipcMain.handle('backup:listAuto', () => listBackups());

  ipcMain.handle('backup:openFolder', async () => {
    await shell.openPath(getBackupsDir());
  });
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    title: 'Friendo Finanças',
    width: 1320,
    height: 860,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: '#f3e6d1',
    autoHideMenuBar: true,
    icon: resolveAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist-renderer/index.html'));
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

const allowMulti = process.env.FRIENDO_ALLOW_MULTI === '1';
const gotLock = allowMulti ? true : app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const resolved = resolvePaths();
    userDataDir = resolved.userData;
    dbPath = resolved.database;
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });

    db = new FriendoDatabase(dbPath);
    createAutoBackup('startup');

    await startLocalApiIfEnabled();
    refreshCodexFiles();
    registerIpcHandlers();
    setupAutoUpdater();

    mainWindow = createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    shutdownResourcesSafely();
  });
}

// Serviço de atualização automática via GitHub Releases (electron-updater).
// Opera exclusivamente em modo empacotado (instalador Windows) e mantém estado reativo para a UI.

import type { UpdateState } from '../../src/shared/types';
import { nowIso } from '../../src/shared/format';

export const GITHUB_OWNER = 'creachec';
export const GITHUB_REPO = 'friendo-financas';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;

const INITIAL_CHECK_DELAY_MS = 5000;
const PERIODIC_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 horas

interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  on(event: string, listener: (...args: unknown[]) => void): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export function extractReleaseNotes(raw: unknown): string | null {
  if (typeof raw === 'string') {
    const clean = raw
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return clean || null;
  }
  if (Array.isArray(raw)) {
    const parts = raw
      .map((entry) => {
        if (typeof entry === 'string') return entry.trim();
        if (entry && typeof entry === 'object') {
          const rec = entry as { version?: string; note?: string | null };
          const text = typeof rec.note === 'string' ? rec.note.replace(/<[^>]+>/g, ' ').trim() : '';
          if (!text) return '';
          return rec.version ? `v${rec.version}: ${text}` : text;
        }
        return '';
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join('\n\n') : null;
  }
  return null;
}

export function formatUpdateError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (!msg) return 'Não foi possível verificar atualizações agora.';
  if (/ENOTFOUND|EAI_AGAIN|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
    return 'Sem conexão com o GitHub no momento. Tente novamente quando estiver online.';
  }
  if (/404|Cannot find latest\.yml|No published versions/i.test(msg)) {
    return 'Nenhuma atualização publicada no GitHub Releases ainda.';
  }
  if (/403|rate limit/i.test(msg)) {
    return 'Limite temporário de consultas ao GitHub atingido. Tente novamente em alguns minutos.';
  }
  return msg.length > 220 ? `${msg.slice(0, 217)}...` : msg;
}

export function createInitialUpdateState(opts: {
  currentVersion: string;
  isPackaged: boolean;
  disabled?: boolean;
}): UpdateState {
  return {
    phase: !opts.isPackaged || opts.disabled ? 'disabled' : 'idle',
    currentVersion: opts.currentVersion,
    availableVersion: null,
    releaseDate: null,
    releaseNotes: null,
    downloadPercent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    bytesPerSecond: 0,
    lastCheckedAt: null,
    error: null,
    isPackaged: opts.isPackaged,
    repoUrl: GITHUB_REPO_URL,
  };
}

export interface UpdaterControllerOptions {
  currentVersion: string;
  isPackaged: boolean;
  disabled?: boolean;
  onStateChange: (state: UpdateState) => void;
  onBeforeQuitAndInstall?: () => void;
  loadUpdater?: () => AutoUpdaterLike | null;
}

export class AppUpdaterController {
  private state: UpdateState;
  private readonly onStateChange: (state: UpdateState) => void;
  private readonly onBeforeQuitAndInstall?: () => void;
  private readonly loadUpdaterFn: () => AutoUpdaterLike | null;
  private updater: AutoUpdaterLike | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private periodicTimer: NodeJS.Timeout | null = null;
  private checkInFlight = false;

  constructor(opts: UpdaterControllerOptions) {
    this.state = createInitialUpdateState({
      currentVersion: opts.currentVersion,
      isPackaged: opts.isPackaged,
      disabled: opts.disabled,
    });
    this.onStateChange = opts.onStateChange;
    this.onBeforeQuitAndInstall = opts.onBeforeQuitAndInstall;
    this.loadUpdaterFn =
      opts.loadUpdater ??
      (() => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const mod = require('electron-updater') as { autoUpdater?: AutoUpdaterLike };
          return mod?.autoUpdater ?? null;
        } catch {
          return null;
        }
      });
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  private setState(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    this.onStateChange({ ...this.state });
    return this.getState();
  }

  start(): void {
    if (this.state.phase === 'disabled') return;
    const u = this.loadUpdaterFn();
    if (!u) {
      this.setState({
        phase: 'error',
        error: 'Módulo de atualização automática indisponível nesta compilação.',
      });
      return;
    }

    this.updater = u;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = true;
    u.allowPrerelease = false;

    u.on('checking-for-update', () => {
      this.setState({
        phase: 'checking',
        error: null,
        lastCheckedAt: nowIso(),
      });
    });

    u.on('update-available', (infoRaw: unknown) => {
      const info = (infoRaw ?? {}) as {
        version?: string;
        releaseDate?: string;
        releaseNotes?: unknown;
      };
      this.setState({
        phase: 'available',
        availableVersion: typeof info.version === 'string' ? info.version : null,
        releaseDate: typeof info.releaseDate === 'string' ? info.releaseDate : null,
        releaseNotes: extractReleaseNotes(info.releaseNotes),
        downloadPercent: 0,
        error: null,
        lastCheckedAt: nowIso(),
      });
    });

    u.on('update-not-available', () => {
      this.setState({
        phase: 'not-available',
        availableVersion: null,
        downloadPercent: 0,
        transferredBytes: 0,
        totalBytes: 0,
        bytesPerSecond: 0,
        error: null,
        lastCheckedAt: nowIso(),
      });
    });

    u.on('download-progress', (progRaw: unknown) => {
      const prog = (progRaw ?? {}) as {
        percent?: number;
        transferred?: number;
        total?: number;
        bytesPerSecond?: number;
      };
      this.setState({
        phase: 'downloading',
        downloadPercent: Math.max(0, Math.min(100, Math.round(Number(prog.percent ?? 0)))),
        transferredBytes: Math.max(0, Math.trunc(Number(prog.transferred ?? 0))),
        totalBytes: Math.max(0, Math.trunc(Number(prog.total ?? 0))),
        bytesPerSecond: Math.max(0, Math.trunc(Number(prog.bytesPerSecond ?? 0))),
        error: null,
      });
    });

    u.on('update-downloaded', (infoRaw: unknown) => {
      const info = (infoRaw ?? {}) as {
        version?: string;
        releaseDate?: string;
        releaseNotes?: unknown;
      };
      this.setState({
        phase: 'downloaded',
        availableVersion:
          typeof info.version === 'string' ? info.version : this.state.availableVersion,
        releaseDate:
          typeof info.releaseDate === 'string' ? info.releaseDate : this.state.releaseDate,
        releaseNotes: extractReleaseNotes(info.releaseNotes) ?? this.state.releaseNotes,
        downloadPercent: 100,
        error: null,
      });
    });

    u.on('error', (err: unknown) => {
      this.setState({
        phase: 'error',
        error: formatUpdateError(err),
        lastCheckedAt: nowIso(),
      });
    });

    // Checa automaticamente alguns segundos após abrir e a cada 4 horas
    this.startupTimer = setTimeout(() => {
      void this.checkNow();
    }, INITIAL_CHECK_DELAY_MS);

    this.periodicTimer = setInterval(() => {
      if (this.state.phase !== 'downloading' && this.state.phase !== 'downloaded') {
        void this.checkNow();
      }
    }, PERIODIC_CHECK_INTERVAL_MS);
  }

  stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  async checkNow(): Promise<UpdateState> {
    if (this.state.phase === 'disabled' || !this.updater) {
      return this.getState();
    }
    if (this.checkInFlight || this.state.phase === 'downloading') {
      return this.getState();
    }
    this.checkInFlight = true;
    try {
      this.setState({ phase: 'checking', error: null, lastCheckedAt: nowIso() });
      await this.updater.checkForUpdates();
    } catch (err) {
      this.setState({
        phase: 'error',
        error: formatUpdateError(err),
        lastCheckedAt: nowIso(),
      });
    } finally {
      this.checkInFlight = false;
    }
    return this.getState();
  }

  async downloadNow(): Promise<UpdateState> {
    if (this.state.phase === 'disabled' || !this.updater) {
      return this.getState();
    }
    if (this.state.phase === 'downloading' || this.state.phase === 'downloaded') {
      return this.getState();
    }
    try {
      this.setState({ phase: 'downloading', error: null });
      await this.updater.downloadUpdate();
    } catch (err) {
      this.setState({
        phase: 'error',
        error: formatUpdateError(err),
      });
    }
    return this.getState();
  }

  quitAndInstall(): { ok: boolean; error?: string } {
    if (this.state.phase !== 'downloaded' || !this.updater) {
      return { ok: false, error: 'Nenhuma atualização baixada pronta para instalar.' };
    }
    try {
      this.stop();
      this.onBeforeQuitAndInstall?.();
      this.updater.quitAndInstall(false, true);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: formatUpdateError(err),
      };
    }
  }
}

import React, { useEffect, useState } from 'react';
import { onlyDigits } from '@shared/format';
import type {
  BackupInfo,
  CodexIntegrationInfo,
  UpdateState,
  ViewScope,
} from '@shared/types';
import { useApp } from '../context';
import { ConfirmButton, Empty, Icon, Meter, Modal, Row, Segmented, Tabs, Tag } from './Primitives';

type SettingsTabId = 'geral' | 'perfil' | 'codex' | 'atualizacoes' | 'backup';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCpfInput(raw: string): string {
  const d = onlyDigits(raw).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function formatCnpjInput(raw: string): string {
  const d = onlyDigits(raw).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function SettingsModal({
  initialTab = 'geral',
  onClose,
}: {
  initialTab?: SettingsTabId;
  onClose: () => void;
}) {
  const { data, theme, toggleTheme, reload, notify, fail, openSetupWizard } = useApp();
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [busy, setBusy] = useState(false);

  // Geral
  const [defaultScope, setDefaultScope] = useState<ViewScope>(data.profile.defaultScope);

  // Perfil
  const [userName, setUserName] = useState(data.profile.userName);
  const [companyName, setCompanyName] = useState(data.profile.companyName);
  const [cpf, setCpf] = useState(formatCpfInput(data.profile.cpf));
  const [cnpj, setCnpj] = useState(formatCnpjInput(data.profile.cnpj));
  const [enableBusiness, setEnableBusiness] = useState(data.profile.enableBusiness);

  // Antigravity
  const [codexInfo, setCodexInfo] = useState<CodexIntegrationInfo>(data.codex);

  // Atualizações via GitHub Releases
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);

  // Backups
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    window.friendoApi.updater
      .getState()
      .then((st) => {
        if (active) setUpdateState(st);
      })
      .catch(() => {});

    const unsub = window.friendoApi.updater.onStateChanged((st) => {
      if (active) setUpdateState(st);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (tab === 'codex') {
      window.friendoApi.codex
        .getInfo()
        .then((info) => setCodexInfo(info))
        .catch(() => {});
    } else if (tab === 'atualizacoes') {
      window.friendoApi.updater
        .getState()
        .then((st) => setUpdateState(st))
        .catch(() => {});
    } else if (tab === 'backup') {
      void refreshBackups();
    }
  }, [tab]);

  async function refreshBackups() {
    setBackupsLoading(true);
    try {
      const list = await window.friendoApi.backup.listAuto();
      setBackups(list);
    } catch {
      setBackups([]);
    } finally {
      setBackupsLoading(false);
    }
  }

  async function handleDefaultScopeChange(next: ViewScope) {
    setDefaultScope(next);
    try {
      await window.friendoApi.profile.update({ defaultScope: next });
      await reload(true);
      notify('Visão padrão ao abrir atualizada.');
    } catch {
      fail('Não foi possível salvar a visão padrão.');
    }
  }

  async function handleSaveProfile(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await window.friendoApi.profile.update({
        userName: userName.trim() || 'Titular',
        companyName: enableBusiness ? companyName.trim() : '',
        cpf: onlyDigits(cpf),
        cnpj: enableBusiness ? onlyDigits(cnpj) : '',
        enableBusiness,
        defaultScope: enableBusiness ? defaultScope : 'pessoal',
      });
      await reload(true);
      notify('Perfil salvo com sucesso.');
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao salvar perfil.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckUpdates() {
    setBusy(true);
    try {
      const next = await window.friendoApi.updater.checkNow();
      setUpdateState(next);
      if (next.phase === 'not-available') {
        notify('Você já está na versão mais recente.');
      } else if (next.phase === 'available' || next.phase === 'downloading') {
        notify(`Nova versão v${next.availableVersion} encontrada!`);
      } else if (next.phase === 'error' && next.error) {
        fail(next.error);
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao verificar atualizações.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadUpdate() {
    setBusy(true);
    try {
      const next = await window.friendoApi.updater.downloadNow();
      setUpdateState(next);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao baixar atualização.');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuitAndInstall() {
    const res = await window.friendoApi.updater.quitAndInstall();
    if (!res.ok && res.error) {
      fail(res.error);
    }
  }

  async function handleEnsureCliPath() {
    setBusy(true);
    try {
      const res = await window.friendoApi.codex.ensureCliInPath();
      const updated = await window.friendoApi.codex.getInfo();
      setCodexInfo(updated);
      if (res.ok) notify(res.message);
      else fail(res.message);
    } catch {
      fail('Não foi possível registrar friendo-cli no PATH.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyCodexPrompt() {
    try {
      await window.friendoApi.codex.copyPrompt();
      notify('Prompt pronto copiado para a área de transferência.');
    } catch {
      fail('Erro ao copiar o prompt.');
    }
  }

  async function handleExportGuide() {
    try {
      const res = await window.friendoApi.codex.exportGuideFile();
      if (res.ok && res.filePath) {
        notify(`GUIA-ANTIGRAVITY.md salvo em ${res.filePath}`);
      }
    } catch {
      fail('Erro ao exportar GUIA-ANTIGRAVITY.md.');
    }
  }

  async function handleRegenerateToken() {
    setBusy(true);
    try {
      const updated = await window.friendoApi.codex.regenerateToken();
      setCodexInfo(updated);
      await reload(true);
      notify('Nova chave da API local gerada com sucesso.');
    } catch {
      fail('Não foi possível gerar uma nova chave da API local.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBackup() {
    setBusy(true);
    try {
      const created = await window.friendoApi.backup.createManual();
      if (created) {
        notify(`Backup salvo: ${created.fileName}`);
        await refreshBackups();
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao criar backup.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreBackup() {
    setBusy(true);
    try {
      const res = await window.friendoApi.backup.restoreManual();
      if (res.ok) {
        notify(res.message || 'Backup restaurado com sucesso.');
        await reload();
        onClose();
      } else if (res.message) {
        fail(res.message);
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao restaurar backup.');
    } finally {
      setBusy(false);
    }
  }

  const scopeOptions: Array<{ id: ViewScope; label: string }> = data.profile.enableBusiness
    ? [
        { id: 'pessoal', label: 'Pessoal' },
        { id: 'pj', label: 'Empresa' },
        { id: 'all', label: 'Geral' },
      ]
    : [{ id: 'pessoal', label: 'Pessoal' }];

  return (
    <Modal title="Ajustes" wide onClose={onClose}>
      <Tabs
        active={tab}
        onChange={(id) => setTab(id as SettingsTabId)}
        items={[
          { id: 'geral', label: 'Geral' },
          { id: 'perfil', label: 'Perfil' },
          { id: 'codex', label: 'Antigravity' },
          { id: 'atualizacoes', label: 'Atualizações' },
          { id: 'backup', label: 'Backup' },
        ]}
      />

      {/* GERAL */}
      {tab === 'geral' && (
        <div className="stack">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
            <div>
              <h3>Tema visual</h3>
              <p className="muted">Modo claro é o padrão, com opção de alternar para escuro.</p>
            </div>
            <Segmented
              value={theme}
              label="Tema visual"
              options={[
                { id: 'light', label: 'Claro (padrão)' },
                { id: 'dark', label: 'Escuro' },
              ]}
              onChange={(next) => {
                if (next !== theme) toggleTheme();
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              flexWrap: 'wrap',
              paddingTop: 14,
              borderTop: '1px solid var(--border)',
            }}
          >
            <div>
              <h3>Escopo padrão ao abrir</h3>
              <p className="muted">Escolha qual visão aparece primeiro quando o aplicativo iniciar.</p>
            </div>
            <Segmented
              value={data.profile.enableBusiness ? defaultScope : 'pessoal'}
              label="Escopo padrão ao abrir"
              options={scopeOptions}
              onChange={(next) => void handleDefaultScopeChange(next)}
            />
          </div>

          <div
            style={{
              paddingTop: 14,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <h3>Assistente de configuração inicial</h3>
              <p className="muted">
                Quer adicionar vários bancos ou cartões passo a passo?
              </p>
            </div>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                onClose();
                openSetupWizard();
              }}
            >
              <Icon name="sliders" size={16} />
              Reabrir assistente de configuração inicial
            </button>
          </div>
        </div>
      )}

      {/* PERFIL */}
      {tab === 'perfil' && (
        <form onSubmit={handleSaveProfile}>
          <div className="form-grid">
            <label htmlFor="settings-user-name">
              Seu nome
              <input
                id="settings-user-name"
                type="text"
                autoComplete="name"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                required
              />
            </label>

            {enableBusiness && (
              <label htmlFor="settings-company-name">
                Nome da empresa
                <input
                  id="settings-company-name"
                  type="text"
                  autoComplete="organization"
                  placeholder="Ex.: Studio Criativo Ltda"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </label>
            )}
          </div>

          <label className="check" htmlFor="settings-enable-business" style={{ marginBottom: 14 }}>
            <input
              id="settings-enable-business"
              type="checkbox"
              checked={enableBusiness}
              onChange={(e) => setEnableBusiness(e.target.checked)}
            />
            <span>Habilitar controle Empresarial (PJ) separado</span>
          </label>

          <fieldset>
            <legend>CPF e CNPJ (privacidade local)</legend>
            <p className="muted" style={{ marginBottom: 10 }}>
              Armazenados apenas no banco SQLite deste PC para identificar automaticamente transferências entre suas próprias contas.
            </p>
            <div className="form-grid">
              <label htmlFor="settings-cpf">
                CPF (opcional)
                <input
                  id="settings-cpf"
                  type="text"
                  inputMode="numeric"
                  placeholder="000.000.000-00"
                  value={cpf}
                  onChange={(e) => setCpf(formatCpfInput(e.target.value))}
                />
              </label>

              {enableBusiness && (
                <label htmlFor="settings-cnpj">
                  CNPJ (opcional)
                  <input
                    id="settings-cnpj"
                    type="text"
                    inputMode="numeric"
                    placeholder="00.000.000/0001-00"
                    value={cnpj}
                    onChange={(e) => setCnpj(formatCnpjInput(e.target.value))}
                  />
                </label>
              )}
            </div>
          </fieldset>

          <div className="actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Salvando...' : 'Salvar perfil'}
            </button>
          </div>
        </form>
      )}

      {/* ATUALIZAÇÕES */}
      {tab === 'atualizacoes' && (
        <div className="stack">
          <div className="tag-row" style={{ marginBottom: 0 }}>
            <Tag tone="info">Versão atual: v{updateState?.currentVersion ?? '1.0.0'}</Tag>
            {updateState?.phase === 'not-available' && <Tag tone="good">Atualizado</Tag>}
            {updateState?.phase === 'checking' && <Tag tone="info">Verificando...</Tag>}
            {updateState?.phase === 'available' && (
              <Tag tone="warning">Nova versão v{updateState.availableVersion}</Tag>
            )}
            {updateState?.phase === 'downloading' && (
              <Tag tone="info">Baixando ({updateState.downloadPercent}%)</Tag>
            )}
            {updateState?.phase === 'downloaded' && (
              <Tag tone="good">v{updateState.availableVersion} pronta para instalar</Tag>
            )}
            {updateState?.phase === 'disabled' && <Tag>Modo desenvolvimento</Tag>}
            {updateState?.phase === 'error' && <Tag tone="danger">Falha na verificação</Tag>}
          </div>

          <p className="muted">
            O Friendo Finanças verifica novas versões automaticamente pelo GitHub Releases ao abrir o aplicativo. Antes de instalar qualquer atualização, um backup local do banco de dados é criado automaticamente.
          </p>

          {updateState?.lastCheckedAt && (
            <p className="muted">
              Última verificação: <strong>{formatDateTime(updateState.lastCheckedAt)}</strong>
            </p>
          )}

          {updateState?.phase === 'disabled' && (
            <div className="callout info" style={{ marginBottom: 0 }}>
              A atualização automática fica ativa na versão instalada via instalador Windows (`.exe`).
            </div>
          )}

          {updateState?.phase === 'downloading' && (
            <div className="stack" style={{ gap: 6 }}>
              <Meter
                value={updateState.downloadPercent}
                max={100}
                tone="good"
                label={`Progresso do download: ${updateState.downloadPercent}%`}
              />
              <small>
                {updateState.downloadPercent}%
                {updateState.totalBytes > 0
                  ? ` · ${formatBytes(updateState.transferredBytes)} de ${formatBytes(updateState.totalBytes)}`
                  : ''}
              </small>
            </div>
          )}

          {updateState?.phase === 'downloaded' && (
            <div className="callout good" style={{ marginBottom: 0 }}>
              A versão <strong>v{updateState.availableVersion}</strong> foi baixada e está pronta. Clique em <strong>Reiniciar e atualizar agora</strong> ou feche o aplicativo normalmente para aplicar na saída.
            </div>
          )}

          {updateState?.error && (
            <div className="callout error" style={{ marginBottom: 0 }}>
              <span>{updateState.error}</span>
            </div>
          )}

          {updateState?.releaseNotes && (
            <div>
              <h3 style={{ marginBottom: 6 }}>Novidades desta versão</h3>
              <div className="code-box">{updateState.releaseNotes}</div>
            </div>
          )}

          <div className="actions">
            {updateState?.phase === 'downloaded' ? (
              <button type="button" className="primary" onClick={() => void handleQuitAndInstall()}>
                <Icon name="refresh" size={16} />
                Reiniciar e atualizar agora
              </button>
            ) : updateState?.phase === 'available' ? (
              <button
                type="button"
                className="primary"
                onClick={() => void handleDownloadUpdate()}
                disabled={busy}
              >
                <Icon name="download" size={16} />
                Baixar atualização v{updateState.availableVersion}
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                onClick={() => void handleCheckUpdates()}
                disabled={
                  busy ||
                  updateState?.phase === 'checking' ||
                  updateState?.phase === 'downloading' ||
                  updateState?.phase === 'disabled'
                }
              >
                <Icon name="refresh" size={16} />
                {updateState?.phase === 'checking' ? 'Verificando...' : 'Verificar atualizações agora'}
              </button>
            )}

            <button
              type="button"
              className="ghost"
              onClick={() => void window.friendoApi.updater.openReleasesPage()}
            >
              <Icon name="arrow" size={16} />
              Ver lançamentos no GitHub
            </button>
          </div>
        </div>
      )}

      {/* ANTIGRAVITY */}
      {tab === 'codex' && (
        <div className="stack">
          <div className="tag-row" style={{ marginBottom: 0 }}>
            <Tag tone={codexInfo.cliAvailableInPath ? 'good' : 'warning'}>
              <Icon name="terminal" size={13} />
              {codexInfo.cliCommand}: {codexInfo.cliAvailableInPath ? 'Ativo no PATH' : 'Fora do PATH'}
            </Tag>
            <Tag tone={codexInfo.apiRunning ? 'good' : 'warning'}>
              API local ({codexInfo.apiUrl}): {codexInfo.apiRunning ? 'Online' : 'Offline'}
            </Tag>
          </div>

          <p className="muted">
            Use o Antigravity neste PC para ler prints, faturas e extratos e lançar direto no seu banco local do Friendo Finanças (somente em 127.0.0.1, nunca exposto na internet).
          </p>

          <div className="actions">
            <button type="button" onClick={handleEnsureCliPath} disabled={busy}>
              <Icon name="terminal" size={16} />
              Registrar friendo-cli no PATH
            </button>
            <button type="button" className="primary" onClick={handleCopyCodexPrompt}>
              <Icon name="copy" size={16} />
              Copiar prompt pronto para o Antigravity
            </button>
            <button type="button" className="ghost" onClick={handleExportGuide}>
              <Icon name="download" size={16} />
              Salvar GUIA-ANTIGRAVITY.md
            </button>
          </div>

          <div>
            <h3 style={{ marginBottom: 8 }}>Prévia do prompt pronto</h3>
            <div className="code-box">{codexInfo.readyPrompt}</div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              paddingTop: 12,
              borderTop: '1px solid var(--border)',
            }}
          >
            <small>
              Se suspeitar que a chave da API local foi compartilhada, gere uma nova chave imediatamente.
            </small>
            <ConfirmButton
              label="Gerar nova chave da API local"
              confirmLabel="Confirmar nova chave"
              onConfirm={() => void handleRegenerateToken()}
              disabled={busy}
            />
          </div>
        </div>
      )}

      {/* BACKUP */}
      {tab === 'backup' && (
        <div className="stack">
          <p className="muted">
            O Friendo Finanças cria backups automáticos locais ao iniciar e ao encerrar o aplicativo. Você também pode salvar ou restaurar um arquivo de backup manualmente.
          </p>

          <div className="actions">
            <button type="button" className="primary" onClick={handleCreateBackup} disabled={busy}>
              <Icon name="download" size={16} />
              Criar backup agora
            </button>
            <ConfirmButton
              label="Restaurar backup"
              confirmLabel="Escolher arquivo e restaurar"
              onConfirm={() => void handleRestoreBackup()}
              disabled={busy}
            />
            <button
              type="button"
              className="ghost"
              onClick={() => void window.friendoApi.backup.openFolder()}
            >
              Abrir pasta de backups
            </button>
          </div>

          <div style={{ paddingTop: 10, borderTop: '1px solid var(--border)' }}>
            <h3 style={{ marginBottom: 8 }}>Backups automáticos recentes</h3>
            {backupsLoading ? (
              <p className="muted">Carregando lista de backups...</p>
            ) : backups.length === 0 ? (
              <Empty title="Nenhum backup automático listado ainda">
                Clique em “Criar backup agora” para salvar uma cópia de segurança imediata.
              </Empty>
            ) : (
              <div className="rows">
                {backups.slice(0, 10).map((b) => (
                  <Row
                    key={b.filePath}
                    title={b.fileName}
                    note={formatDateTime(b.createdAt)}
                    value={formatBytes(b.sizeBytes)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

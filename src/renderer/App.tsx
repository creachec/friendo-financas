import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  currentMonthIso,
  monthLabel,
  shiftMonth,
  todayIso,
  weekdayDate,
} from '@shared/format';
import type {
  AppProfile,
  DashboardData,
  RouteState,
  SectionId,
  TxFilterParams,
  UpdateState,
  ViewScope,
} from '@shared/types';
import { AppContext, type AppContextValue, type DialogState } from './context';
import {
  BalancesTab,
  CardsTab,
  ChecksTab,
  ImportTab,
} from './components/AccountsCardsPage';
import { HomePage } from './components/HomePage';
import {
  AccountModal,
  BillModal,
  BudgetModal,
  GoalModal,
  LoanModal,
  ManualTxModal,
  PayInvoiceModal,
  TxDetailModal,
} from './components/Modals';
import {
  BillsTab,
  BudgetTab,
  GoalsTab,
  LoansTab,
  PlanMonthTab,
  PurchaseSimTab,
} from './components/PlanPage';
import { Icon, Tabs, Tag } from './components/Primitives';
import { ReportsPage } from './components/ReportsPage';
import { SettingsModal } from './components/SettingsModal';
import { SetupWizard } from './components/SetupWizard';
import {
  CalendarTab,
  ReviewTab,
  RulesTab,
  TransactionsTab,
} from './components/TransactionsPage';

const FRIENDO_LOGO_URL = new URL('./assets/friendo.svg', import.meta.url).href;

const NAV_ITEMS: Array<{ id: SectionId; label: string; icon: string }> = [
  { id: 'inicio', label: 'Início', icon: 'home' },
  { id: 'lancamentos', label: 'Lançamentos', icon: 'list' },
  { id: 'planejar', label: 'Planejar', icon: 'target' },
  { id: 'contas', label: 'Contas', icon: 'wallet' },
  { id: 'relatorios', label: 'Relatórios', icon: 'bars' },
];

const SECTION_TITLES: Record<SectionId, string> = {
  inicio: 'Início',
  lancamentos: 'Lançamentos',
  planejar: 'Planejar',
  contas: 'Contas',
  relatorios: 'Relatórios',
};

const DEFAULT_TAB: Record<SectionId, string> = {
  inicio: '',
  lancamentos: 'todos',
  planejar: 'mes',
  contas: 'saldos',
  relatorios: '',
};

const MONTHLY_SECTIONS = new Set<SectionId>(['inicio', 'lancamentos', 'planejar', 'relatorios']);

interface ToastMessage {
  text: string;
  tone: 'ok' | 'error';
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [profile, setProfile] = useState<AppProfile | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [scope, setScopeState] = useState<ViewScope>('pessoal');
  const [month, setMonth] = useState<string>(() => currentMonthIso());
  const [route, setRoute] = useState<RouteState>({ section: 'inicio', tab: '' });
  const [txFilters, setTxFilters] = useState<TxFilterParams>({});

  const [data, setData] = useState<DashboardData | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  const reqIdRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  // Aplica tema no root HTML (claro por padrão)
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Atualiza título da janela conforme a seção ativa
  useEffect(() => {
    if (!profile?.setupCompleted || wizardOpen) {
      document.title = 'Configuração inicial | Friendo Finanças';
    } else {
      document.title = `${SECTION_TITLES[route.section]} | Friendo Finanças`;
    }
  }, [route.section, profile?.setupCompleted, wizardOpen]);

  const showToast = useCallback((text: string, tone: 'ok' | 'error') => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const notify = useCallback((msg: string) => showToast(msg, 'ok'), [showToast]);
  const fail = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);

  const fetchDashboard = useCallback(
    async (targetScope: ViewScope, targetMonth: string, silent = false) => {
      const reqId = ++reqIdRef.current;
      if (!silent) setBusy(true);
      setLoadError(null);
      try {
        const next = await window.friendoApi.dashboard.get({
          scope: targetScope,
          month: targetMonth,
        });
        if (reqId !== reqIdRef.current) return;
        setData(next);
        setProfile(next.profile);
        setTheme(next.profile.theme === 'dark' ? 'dark' : 'light');

        if (!next.profile.enableBusiness && targetScope !== 'pessoal') {
          setScopeState('pessoal');
        }
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        setLoadError(err instanceof Error ? err.message : 'Não foi possível carregar os dados.');
      } finally {
        if (reqId === reqIdRef.current) setBusy(false);
      }
    },
    [],
  );

  // Carga inicial do aplicativo
  useEffect(() => {
    let active = true;
    setBooting(true);
    setBootError(null);

    window.friendoApi.profile
      .get()
      .then(async (prof) => {
        if (!active) return;
        setProfile(prof);
        setTheme(prof.theme === 'dark' ? 'dark' : 'light');
        const initialScope: ViewScope = prof.enableBusiness
          ? prof.defaultScope || 'pessoal'
          : 'pessoal';
        setScopeState(initialScope);

        if (prof.setupCompleted) {
          await fetchDashboard(initialScope, currentMonthIso());
        }
      })
      .catch((err) => {
        if (!active) return;
        setBootError(err instanceof Error ? err.message : 'Falha ao iniciar o Friendo Finanças.');
      })
      .finally(() => {
        if (active) setBooting(false);
      });

    return () => {
      active = false;
    };
  }, [fetchDashboard]);

  // Recarrega quando escopo ou mês mudar após o setup
  const isReadyForDashboard = Boolean(profile?.setupCompleted) && !wizardOpen && !booting;
  const initialMountSkippedRef = useRef(false);

  useEffect(() => {
    if (!isReadyForDashboard) return;
    if (!initialMountSkippedRef.current) {
      initialMountSkippedRef.current = true;
      if (data) return;
    }
    void fetchDashboard(scope, month);
  }, [scope, month, isReadyForDashboard, fetchDashboard]);

  // Escuta estado da atualização automática via GitHub Releases
  useEffect(() => {
    let active = true;
    window.friendoApi.updater
      .getState()
      .then((st) => {
        if (active) setUpdateState(st);
      })
      .catch(() => {});

    const unsubscribe = window.friendoApi.updater.onStateChanged((st) => {
      if (!active) return;
      setUpdateState(st);
      if (st.phase === 'downloaded') {
        setUpdateBannerDismissed(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const setScope = useCallback((next: ViewScope) => {
    setScopeState(next);
    setTxFilters({});
  }, []);

  const go = useCallback((section: SectionId, tab?: string) => {
    setRoute({ section, tab: tab ?? DEFAULT_TAB[section] });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const showTransactions = useCallback((patch: Partial<TxFilterParams>) => {
    setTxFilters({ ...patch });
    setRoute({ section: 'lancamentos', tab: 'todos' });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const reload = useCallback(
    async (silent = false) => {
      await fetchDashboard(scope, month, silent);
    },
    [fetchDashboard, scope, month],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: 'light' | 'dark' = prev === 'dark' ? 'light' : 'dark';
      void window.friendoApi.profile.update({ theme: next }).catch(() => {});
      return next;
    });
  }, []);

  const toggleHidden = useCallback(() => {
    setHidden((prev) => !prev);
  }, []);

  const openDialog = useCallback((next: DialogState | null) => {
    setDialog(next);
  }, []);

  const closeDialog = useCallback(() => {
    setDialog(null);
  }, []);

  const openSetupWizard = useCallback(() => {
    setWizardOpen(true);
  }, []);

  const handleSetupFinished = useCallback(async () => {
    const prof = await window.friendoApi.profile.get();
    setProfile(prof);
    setTheme(prof.theme === 'dark' ? 'dark' : 'light');
    const targetScope: ViewScope = prof.enableBusiness
      ? prof.defaultScope || 'pessoal'
      : 'pessoal';
    setScopeState(targetScope);
    setWizardOpen(false);
    setRoute({ section: 'inicio', tab: '' });
    initialMountSkippedRef.current = true;
    await fetchDashboard(targetScope, month);
  }, [fetchDashboard, month]);

  const contextValue = useMemo<AppContextValue | null>(() => {
    if (!data) return null;
    return {
      data,
      scope,
      setScope,
      month,
      setMonth,
      route,
      go,
      showTransactions,
      txFilters,
      setTxFilters,
      busy,
      hidden,
      theme,
      toggleTheme,
      toggleHidden,
      openDialog,
      closeDialog,
      reload,
      notify,
      fail,
      openSetupWizard,
    };
  }, [
    data,
    scope,
    setScope,
    month,
    route,
    go,
    showTransactions,
    txFilters,
    busy,
    hidden,
    theme,
    toggleTheme,
    toggleHidden,
    openDialog,
    closeDialog,
    reload,
    notify,
    fail,
    openSetupWizard,
  ]);

  if (booting) {
    return (
      <div className="setup-shell" style={{ justifyContent: 'center' }}>
        <div className="card" style={{ maxWidth: 420, width: '100%', textAlign: 'center', padding: 32 }}>
          <div className="logo" style={{ justifyContent: 'center', marginBottom: 14 }}>
            <span>
              <img src={FRIENDO_LOGO_URL} alt="" width={36} height={36} />
            </span>
            <div style={{ textAlign: 'left' }}>
              <strong>friendo finanças</strong>
              <small>Carregando banco local...</small>
            </div>
          </div>
          <p className="muted">Preparando suas contas e resumos.</p>
        </div>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="setup-shell" style={{ justifyContent: 'center' }}>
        <div className="card" style={{ maxWidth: 500, width: '100%' }}>
          <h1 style={{ marginBottom: 8 }}>Não foi possível iniciar</h1>
          <p className="muted" style={{ marginBottom: 16 }}>{bootError}</p>
          <button type="button" className="primary" onClick={() => window.location.reload()}>
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!profile || !profile.setupCompleted || wizardOpen) {
    return (
      <SetupWizard
        onFinished={handleSetupFinished}
        canCancel={Boolean(profile?.setupCompleted)}
        onCancel={() => setWizardOpen(false)}
      />
    );
  }

  if (!data || !contextValue) {
    return (
      <div className="setup-shell" style={{ justifyContent: 'center' }}>
        <div className="card" style={{ maxWidth: 440, width: '100%', textAlign: 'center', padding: 28 }}>
          {loadError ? (
            <>
              <h2 style={{ marginBottom: 8 }}>Erro ao carregar o painel</h2>
              <p className="muted" style={{ marginBottom: 14 }}>{loadError}</p>
              <button type="button" className="primary" onClick={() => void fetchDashboard(scope, month)}>
                Tentar novamente
              </button>
            </>
          ) : (
            <p className="muted">Carregando painel financeiro...</p>
          )}
        </div>
      </div>
    );
  }

  const sectionTabs =
    route.section === 'lancamentos'
      ? [
          { id: 'todos', label: 'Todos' },
          { id: 'calendario', label: 'Calendário' },
          { id: 'revisar', label: 'A revisar' },
          { id: 'regras', label: 'Regras' },
        ]
      : route.section === 'planejar'
        ? [
            { id: 'mes', label: 'Mês' },
            { id: 'simular', label: 'Posso comprar?' },
            { id: 'fixas', label: 'Contas fixas' },
            { id: 'orcamento', label: 'Orçamento' },
            { id: 'metas', label: 'Metas' },
            { id: 'emprestimos', label: 'Empréstimos' },
          ]
        : route.section === 'contas'
          ? [
              { id: 'saldos', label: 'Saldos' },
              { id: 'cartoes', label: 'Cartões' },
              { id: 'importar', label: 'Importar' },
              { id: 'conferencia', label: 'Conferência' },
            ]
          : null;

  const tabCounts: Record<string, number> | undefined =
    route.section === 'lancamentos'
      ? { revisar: data.summary.reviewCount }
      : route.section === 'contas'
        ? { conferencia: data.mismatches.length }
        : undefined;

  const activeScopeTag =
    scope === 'pj' ? (
      <Tag tone="pj">{profile.companyName || 'Empresarial'}</Tag>
    ) : scope === 'all' ? (
      <Tag tone="info">Visão geral</Tag>
    ) : (
      <Tag tone="pf">Pessoal</Tag>
    );

  return (
    <AppContext.Provider value={contextValue}>
      <div className={hidden ? 'money-hidden' : ''}>
        <aside className="sidebar" aria-label="Menu lateral">
          <div className="logo">
            <span>
              <img src={FRIENDO_LOGO_URL} alt="" width={36} height={36} />
            </span>
            <div>
              <strong>friendo</strong>
              <small>finanças</small>
            </div>
          </div>

          {profile.enableBusiness && (
            <div className="scope-box" role="group" aria-label="Alternar perfil financeiro">
              {(
                [
                  ['pessoal', 'Pessoal'],
                  ['pj', 'Empresa'],
                  ['all', 'Geral'],
                ] as Array<[ViewScope, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={scope === id ? 'active' : ''}
                  aria-pressed={scope === id}
                  onClick={() => setScope(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <nav aria-label="Seções principais">
            {NAV_ITEMS.map((item) => {
              const isActive = route.section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={isActive ? 'active' : ''}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => go(item.id)}
                >
                  <Icon name={item.icon} size={18} />
                  <span>{item.label}</span>
                  {item.id === 'lancamentos' && data.summary.reviewCount > 0 && (
                    <span className="count">{data.summary.reviewCount}</span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="sidebar-bottom">
            <button
              type="button"
              className="primary wide"
              onClick={() => openDialog({ kind: 'manual' })}
            >
              <Icon name="plus" size={16} />
              Lançar movimentação
            </button>
            <div className="private-note">
              <Icon name="shield-check" size={14} />
              <span>
                100% local{updateState?.currentVersion ? ` · v${updateState.currentVersion}` : ''}
              </span>
            </div>
          </div>
        </aside>

        <div className="workspace">
          <header className="topbar">
            <div className="topbar-title">
              <small>{weekdayDate(todayIso())}</small>
              <div className="topbar-title-row">
                <h1>{SECTION_TITLES[route.section]}</h1>
                {activeScopeTag}
              </div>
            </div>

            <div className="top-actions">
              {MONTHLY_SECTIONS.has(route.section) && (
                <div className="month-stepper" role="group" aria-label="Selecionar mês">
                  <button
                    type="button"
                    className="ghost icon"
                    aria-label="Mês anterior"
                    onClick={() => setMonth((m) => shiftMonth(m, -1))}
                  >
                    <Icon name="back" size={16} />
                  </button>
                  <span>{monthLabel(month)}</span>
                  <button
                    type="button"
                    className="ghost icon"
                    aria-label="Próximo mês"
                    onClick={() => setMonth((m) => shiftMonth(m, 1))}
                  >
                    <Icon name="arrow" size={16} />
                  </button>
                </div>
              )}

              <button
                type="button"
                className="ghost icon"
                aria-label={hidden ? 'Mostrar valores' : 'Ocultar valores'}
                aria-pressed={hidden}
                title={hidden ? 'Mostrar valores' : 'Ocultar valores'}
                onClick={toggleHidden}
              >
                <Icon name={hidden ? 'eye' : 'eyeOff'} size={18} />
              </button>

              <button
                type="button"
                className="ghost icon"
                aria-label="Atualizar dados"
                title="Atualizar dados"
                disabled={busy}
                onClick={() => void reload()}
              >
                <Icon name="refresh" size={18} />
              </button>

              <button
                type="button"
                className="ghost"
                onClick={() => openDialog({ kind: 'settings', initialTab: 'codex' })}
              >
                <Icon name="bot" size={16} />
                <span>Conectar IA</span>
              </button>

              <button
                type="button"
                className="ghost icon"
                aria-label="Ajustes"
                title="Ajustes"
                onClick={() => openDialog({ kind: 'settings', initialTab: 'geral' })}
              >
                <Icon name="sliders" size={18} />
              </button>
            </div>
          </header>

          {sectionTabs && (
            <Tabs
              items={sectionTabs}
              active={route.tab || DEFAULT_TAB[route.section]}
              counts={tabCounts}
              onChange={(tab) => go(route.section, tab)}
            />
          )}

          <main className={busy ? 'is-busy' : ''} tabIndex={-1}>
            {!updateBannerDismissed &&
              updateState &&
              (updateState.phase === 'downloaded' || updateState.phase === 'downloading') && (
                <div className="callout info" role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <span>
                    {updateState.phase === 'downloaded' ? (
                      <>
                        <strong>Atualização v{updateState.availableVersion} pronta!</strong> Reinicie o aplicativo para instalar com backup automático.
                      </>
                    ) : (
                      <>
                        <strong>Baixando atualização v{updateState.availableVersion}...</strong> {updateState.downloadPercent}%
                      </>
                    )}
                  </span>
                  <div className="actions">
                    {updateState.phase === 'downloaded' ? (
                      <button
                        type="button"
                        className="primary small"
                        onClick={() => {
                          void window.friendoApi.updater.quitAndInstall().then((res) => {
                            if (!res.ok && res.error) fail(res.error);
                          });
                        }}
                      >
                        <Icon name="refresh" size={14} />
                        Reiniciar e atualizar
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ghost small"
                        onClick={() => openDialog({ kind: 'settings', initialTab: 'atualizacoes' })}
                      >
                        Ver detalhes
                      </button>
                    )}
                    <button
                      type="button"
                      className="ghost small"
                      onClick={() => setUpdateBannerDismissed(true)}
                    >
                      Depois
                    </button>
                  </div>
                </div>
              )}

            {loadError && (
              <div className="callout error" role="alert">
                <span>{loadError}</span>
                <button type="button" className="ghost small" onClick={() => void reload()}>
                  Tentar novamente
                </button>
              </div>
            )}

            {route.section === 'inicio' && <HomePage />}

            {route.section === 'lancamentos' && (
              <>
                {(route.tab === 'todos' || !route.tab) && <TransactionsTab />}
                {route.tab === 'calendario' && <CalendarTab />}
                {route.tab === 'revisar' && <ReviewTab />}
                {route.tab === 'regras' && <RulesTab />}
              </>
            )}

            {route.section === 'planejar' && (
              <>
                {(route.tab === 'mes' || !route.tab) && <PlanMonthTab />}
                {route.tab === 'simular' && <PurchaseSimTab />}
                {route.tab === 'fixas' && <BillsTab />}
                {route.tab === 'orcamento' && <BudgetTab />}
                {route.tab === 'metas' && <GoalsTab />}
                {route.tab === 'emprestimos' && <LoansTab />}
              </>
            )}

            {route.section === 'contas' && (
              <>
                {(route.tab === 'saldos' || !route.tab) && <BalancesTab />}
                {route.tab === 'cartoes' && <CardsTab />}
                {route.tab === 'importar' && <ImportTab />}
                {route.tab === 'conferencia' && <ChecksTab />}
              </>
            )}

            {route.section === 'relatorios' && <ReportsPage />}
          </main>
        </div>

        {/* Modais */}
        {dialog?.kind === 'manual' && (
          <ManualTxModal
            defaultAccountSlug={dialog.defaultAccountSlug}
            defaultType={dialog.defaultType}
            onClose={closeDialog}
          />
        )}
        {dialog?.kind === 'tx' && <TxDetailModal tx={dialog.tx} onClose={closeDialog} />}
        {dialog?.kind === 'account' && (
          <AccountModal
            account={dialog.account}
            forceCreditCard={dialog.forceCreditCard}
            onClose={closeDialog}
          />
        )}
        {dialog?.kind === 'pay-invoice' && (
          <PayInvoiceModal
            card={dialog.card}
            invoiceMonth={dialog.invoiceMonth}
            onClose={closeDialog}
          />
        )}
        {dialog?.kind === 'bill' && <BillModal bill={dialog.bill} onClose={closeDialog} />}
        {dialog?.kind === 'budget' && (
          <BudgetModal
            categorySlug={dialog.categorySlug}
            categoryName={dialog.categoryName}
            limitCents={dialog.limitCents}
            onClose={closeDialog}
          />
        )}
        {dialog?.kind === 'goal' && <GoalModal goal={dialog.goal} onClose={closeDialog} />}
        {dialog?.kind === 'loan' && <LoanModal loan={dialog.loan} onClose={closeDialog} />}
        {dialog?.kind === 'settings' && (
          <SettingsModal initialTab={dialog.initialTab} onClose={closeDialog} />
        )}

        {/* Toast */}
        {toast && (
          <div
            className="toast"
            role={toast.tone === 'error' ? 'alert' : 'status'}
            aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
          >
            <Icon name={toast.tone === 'error' ? 'alert' : 'circle-check'} size={16} />
            <span>{toast.text}</span>
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}

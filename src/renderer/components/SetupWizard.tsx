import React, { useEffect, useMemo, useState } from 'react';
import {
  BANK_CATALOG,
  BANK_GROUP_LABELS,
  type BankCatalogItem,
  type BankGroup,
} from '@shared/banks';
import {
  normalizeText,
  onlyDigits,
  parseMoneyToCents,
} from '@shared/format';
import type {
  AccountInput,
  AccountKind,
  AccountView,
  CardBrand,
  CodexIntegrationInfo,
  OwnerScope,
  SetupWizardPayload,
} from '@shared/types';
import { BankLogo } from './BankLogo';
import { Icon, Tag } from './Primitives';

const FRIENDO_LOGO_URL = new URL('../assets/friendo.svg', import.meta.url).href;

interface DraftAccount {
  uid: string;
  name: string;
  institutionSlug: string;
  owner: OwnerScope;
  kind: Exclude<AccountKind, 'cartao_credito'>;
  openingBalanceStr: string;
}

interface DraftCard {
  uid: string;
  name: string;
  institutionSlug: string;
  owner: OwnerScope;
  cardBrand: CardBrand;
  lastFour: string;
  creditLimitStr: string;
  closingDay: string;
  dueDay: string;
  paymentAccountRef: string; // '' | 'draft:<uid>' | 'existing:<id>'
  initialUsedStr: string;
}

const ACCOUNT_KIND_OPTIONS: Array<{ value: Exclude<AccountKind, 'cartao_credito'>; label: string }> = [
  { value: 'conta_corrente', label: 'Conta corrente' },
  { value: 'poupanca', label: 'Poupança' },
  { value: 'carteira_digital', label: 'Carteira digital' },
  { value: 'dinheiro', label: 'Dinheiro / Caixa' },
  { value: 'beneficios', label: 'Benefícios' },
];

const CARD_BRAND_OPTIONS: Array<{ value: CardBrand; label: string }> = [
  { value: 'visa', label: 'Visa' },
  { value: 'mastercard', label: 'Mastercard' },
  { value: 'elo', label: 'Elo' },
  { value: 'amex', label: 'Amex' },
  { value: 'hipercard', label: 'Hipercard' },
  { value: 'outro', label: 'Outro' },
];

type BankFilter = 'populares' | 'todos' | BankGroup;

let draftCounter = 1;
function nextUid(prefix: string): string {
  draftCounter += 1;
  return `${prefix}-${draftCounter}`;
}

function clampDay(raw: string, fallback: number): number {
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n) || n < 1 || n > 31) return fallback;
  return n;
}

function formatCpfPreview(raw: string): string {
  const d = onlyDigits(raw).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function formatCnpjPreview(raw: string): string {
  const d = onlyDigits(raw).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function SetupWizard({
  onFinished,
  canCancel,
  onCancel,
}: {
  onFinished: () => Promise<void>;
  canCancel?: boolean;
  onCancel?: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Passo 1 — Perfil
  const [userName, setUserName] = useState('');
  const [enableBusiness, setEnableBusiness] = useState(true);
  const [companyName, setCompanyName] = useState('');
  const [cpf, setCpf] = useState('');
  const [cnpj, setCnpj] = useState('');

  // Contas existentes (ao reabrir assistente)
  const [existingAccounts, setExistingAccounts] = useState<AccountView[]>([]);

  // Passo 2 — Contas bancárias e carteiras
  const [bankSearch, setBankSearch] = useState('');
  const [bankFilter, setBankFilter] = useState<BankFilter>('populares');
  const [accounts, setAccounts] = useState<DraftAccount[]>([]);

  // Passo 3 — Cartões de crédito
  const [cardBankSearch, setCardBankSearch] = useState('');
  const [cards, setCards] = useState<DraftCard[]>([]);

  // Passo 4 — Antigravity + conclusão
  const [codexInfo, setCodexInfo] = useState<CodexIntegrationInfo | null>(null);
  const [codexNotice, setCodexNotice] = useState<string | null>(null);
  const [cliBusy, setCliBusy] = useState(false);

  // Carrega perfil e contas existentes se o usuário reabriu o assistente
  useEffect(() => {
    let active = true;
    Promise.all([
      window.friendoApi.profile.get().catch(() => null),
      window.friendoApi.accounts.list('all').catch(() => []),
    ]).then(([prof, accs]) => {
      if (!active) return;
      if (prof) {
        if (prof.userName) setUserName(prof.userName);
        if (prof.companyName) setCompanyName(prof.companyName);
        if (prof.cpf) setCpf(formatCpfPreview(prof.cpf));
        if (prof.cnpj) setCnpj(formatCnpjPreview(prof.cnpj));
        setEnableBusiness(prof.enableBusiness);
      }
      if (Array.isArray(accs)) {
        setExistingAccounts(accs.filter((a) => !a.archived));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Lista combinada de contas bancárias (não-cartão) disponíveis para pagamento de fatura
  const availableBankAccounts = useMemo(() => {
    const list: Array<{ ref: string; name: string; owner: OwnerScope; kind: AccountKind; draftIndex?: number; existingId?: number }> = [];
    accounts.forEach((acc, idx) => {
      list.push({
        ref: `draft:${acc.uid}`,
        name: acc.name.trim() || 'Conta sem nome',
        owner: enableBusiness ? acc.owner : 'pessoal',
        kind: acc.kind,
        draftIndex: idx,
      });
    });
    existingAccounts
      .filter((a) => a.kind !== 'cartao_credito')
      .forEach((acc) => {
        list.push({
          ref: `existing:${acc.id}`,
          name: acc.name,
          owner: acc.owner,
          kind: acc.kind,
          existingId: acc.id,
        });
      });
    return list;
  }, [accounts, existingAccounts, enableBusiness]);

  const filteredBanks = useMemo(() => {
    const q = normalizeText(bankSearch);
    return BANK_CATALOG.filter((b) => {
      if (q) {
        return normalizeText(b.name).includes(q) || normalizeText(b.shortName).includes(q);
      }
      if (bankFilter === 'populares') return Boolean(b.popular);
      if (bankFilter === 'todos') return true;
      return b.group === bankFilter;
    });
  }, [bankSearch, bankFilter]);

  const filteredCardBanks = useMemo(() => {
    const q = normalizeText(cardBankSearch);
    return BANK_CATALOG.filter((b) => {
      if (!b.supportsCreditCard) return false;
      if (!q) return true;
      return normalizeText(b.name).includes(q) || normalizeText(b.shortName).includes(q);
    });
  }, [cardBankSearch]);

  const hasOfficeCashBox = useMemo(
    () =>
      accounts.some((a) => a.owner === 'pj' && a.kind === 'dinheiro') ||
      existingAccounts.some((a) => a.owner === 'pj' && a.kind === 'dinheiro'),
    [accounts, existingAccounts],
  );

  function addBankAccount(bank: BankCatalogItem) {
    const defaultOwner: OwnerScope =
      bank.group === 'pj_maquininha' && enableBusiness ? 'pj' : 'pessoal';
    const defaultKind: Exclude<AccountKind, 'cartao_credito'> =
      bank.group === 'beneficios'
        ? 'beneficios'
        : bank.group === 'dinheiro'
          ? 'dinheiro'
          : 'conta_corrente';

    const baseName =
      defaultOwner === 'pj' && !bank.name.toLowerCase().includes('pj')
        ? `${bank.shortName} PJ`
        : bank.name;

    const existingCount = accounts.filter((a) => a.institutionSlug === bank.slug).length;
    const finalName = existingCount > 0 ? `${baseName} ${existingCount + 1}` : baseName;

    setAccounts((prev) => [
      ...prev,
      {
        uid: nextUid('acc'),
        name: finalName,
        institutionSlug: bank.slug,
        owner: defaultOwner,
        kind: defaultKind,
        openingBalanceStr: '',
      },
    ]);
  }

  function addBusinessCashBox() {
    setAccounts((prev) => [
      ...prev,
      {
        uid: nextUid('acc'),
        name: 'Caixa Físico PJ',
        institutionSlug: 'caixa-fisico',
        owner: 'pj',
        kind: 'dinheiro',
        openingBalanceStr: '',
      },
    ]);
  }

  function addCreditCard(bank: BankCatalogItem) {
    const owner: OwnerScope =
      bank.group === 'pj_maquininha' && enableBusiness ? 'pj' : 'pessoal';
    const countSame = cards.filter((c) => c.institutionSlug === bank.slug).length;
    const defaultPay =
      availableBankAccounts.find((a) => a.owner === owner && a.kind !== 'beneficios') ??
      availableBankAccounts[0];

    setCards((prev) => [
      ...prev,
      {
        uid: nextUid('card'),
        name: countSame > 0 ? `Cartão ${bank.shortName} ${countSame + 1}` : `Cartão ${bank.shortName}`,
        institutionSlug: bank.slug,
        owner,
        cardBrand: 'mastercard',
        lastFour: '',
        creditLimitStr: '',
        closingDay: '5',
        dueDay: '12',
        paymentAccountRef: defaultPay?.ref ?? '',
        initialUsedStr: '',
      },
    ]);
  }

  async function saveAllAndAdvanceToCodex() {
    setError(null);
    setSaving(true);
    try {
      const cleanAccounts: AccountInput[] = accounts
        .filter((a) => a.name.trim().length > 0)
        .map((a) => ({
          name: a.name.trim(),
          institutionSlug: a.institutionSlug,
          kind: a.kind,
          owner: enableBusiness ? a.owner : 'pessoal',
          restricted: a.kind === 'beneficios',
          openingBalanceCents: parseMoneyToCents(a.openingBalanceStr),
        }));

      const validCards = cards.filter((c) => c.name.trim().length > 0);
      const cleanCards: AccountInput[] = validCards.map((c) => {
        const existingPayId = c.paymentAccountRef.startsWith('existing:')
          ? Number(c.paymentAccountRef.slice('existing:'.length))
          : null;
        return {
          name: c.name.trim(),
          institutionSlug: c.institutionSlug,
          kind: 'cartao_credito',
          owner: enableBusiness ? c.owner : 'pessoal',
          cardBrand: c.cardBrand,
          lastFour: onlyDigits(c.lastFour).slice(0, 4) || null,
          creditLimitCents: Math.max(0, parseMoneyToCents(c.creditLimitStr)),
          closingDay: clampDay(c.closingDay, 5),
          dueDay: clampDay(c.dueDay, 12),
          paymentAccountId: existingPayId && Number.isFinite(existingPayId) ? existingPayId : null,
          initialUsedLimitCents: Math.max(0, parseMoneyToCents(c.initialUsedStr)),
        };
      });

      const payload: SetupWizardPayload = {
        profile: {
          userName: userName.trim() || 'Titular',
          companyName: enableBusiness ? companyName.trim() : '',
          cpf: onlyDigits(cpf),
          cnpj: enableBusiness ? onlyDigits(cnpj) : '',
          enableBusiness,
        },
        accounts: cleanAccounts,
        creditCards: cleanCards,
      };

      await window.friendoApi.profile.completeSetup(payload);

      // Vincula paymentAccountId nos cartões recém-criados caso tenham escolhido conta criada no passo 2
      const cardsNeedingDraftLink = validCards.filter((c) => c.paymentAccountRef.startsWith('draft:'));

      if (cardsNeedingDraftLink.length > 0) {
        const allAccs = await window.friendoApi.accounts.list('all');

        for (const draftCard of cardsNeedingDraftLink) {
          const targetUid = draftCard.paymentAccountRef.slice('draft:'.length);
          const draftBank = accounts.find((a) => a.uid === targetUid);
          if (!draftBank) continue;
          const cardOwner: OwnerScope = enableBusiness ? draftCard.owner : 'pessoal';
          const bankOwner: OwnerScope = enableBusiness ? draftBank.owner : 'pessoal';

          const createdCard = allAccs.find(
            (a) =>
              a.kind === 'cartao_credito' &&
              a.name === draftCard.name.trim() &&
              a.owner === cardOwner,
          );
          const createdBank = allAccs.find(
            (a) =>
              a.kind !== 'cartao_credito' &&
              a.name === draftBank.name.trim() &&
              a.owner === bankOwner,
          );
          if (createdCard && createdBank) {
            await window.friendoApi.accounts
              .update(createdCard.id, { paymentAccountId: createdBank.id })
              .catch(() => {});
          }
        }
      }

      const info = await window.friendoApi.codex.getInfo().catch(() => null);
      setCodexInfo(info);
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir a configuração.');
    } finally {
      setSaving(false);
    }
  }

  function handleNext() {
    setError(null);
    if (step === 1) {
      if (!userName.trim()) {
        setError('Informe seu nome para personalizar o aplicativo.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      setStep(3);
      return;
    }
    if (step === 3) {
      void saveAllAndAdvanceToCodex();
    }
  }

  function handleBack() {
    setError(null);
    if (step === 2) setStep(1);
    else if (step === 3) setStep(2);
  }

  async function handleEnsureCli() {
    setCliBusy(true);
    setCodexNotice(null);
    try {
      const res = await window.friendoApi.codex.ensureCliInPath();
      setCodexNotice(res.message);
      const updated = await window.friendoApi.codex.getInfo().catch(() => null);
      if (updated) setCodexInfo(updated);
    } catch (err) {
      setCodexNotice(err instanceof Error ? err.message : 'Falha ao configurar friendo-cli no PATH.');
    } finally {
      setCliBusy(false);
    }
  }

  async function handleCopyPrompt() {
    setCodexNotice(null);
    try {
      await window.friendoApi.codex.copyPrompt();
      setCodexNotice('Prompt pronto copiado para a área de transferência.');
    } catch {
      setCodexNotice('Não foi possível copiar o prompt automaticamente.');
    }
  }

  async function handleExportGuide() {
    setCodexNotice(null);
    try {
      const res = await window.friendoApi.codex.exportGuideFile();
      if (res.ok && res.filePath) {
        setCodexNotice(`Guia salvo em: ${res.filePath}`);
      }
    } catch {
      setCodexNotice('Não foi possível salvar o arquivo de guia.');
    }
  }

  const visibleSteps = useMemo(() => {
    const base: Array<{ num: 1 | 2 | 3 | 4; label: string }> = [
      { num: 1, label: 'Perfil' },
      { num: 2, label: 'Contas' },
      { num: 3, label: 'Cartões' },
      { num: 4, label: 'Antigravity' },
    ];
    return base;
  }, []);

  return (
    <div className="setup-shell">
      <main className="setup-card" aria-label="Assistente de configuração inicial">
        <header className="setup-header">
          <div className="logo">
            <span>
              <img src={FRIENDO_LOGO_URL} alt="" width={36} height={36} />
            </span>
            <div>
              <strong>friendo finanças</strong>
              <small>Configuração inicial · 100% local neste computador</small>
            </div>
          </div>
          {canCancel && onCancel && (
            <button type="button" className="ghost small" onClick={onCancel}>
              Voltar ao app
            </button>
          )}
        </header>

        <ol className="setup-steps" aria-label="Etapas da configuração">
          {visibleSteps.map((s, idx) => {
            const isDone = step > s.num;
            const isActive = step === s.num;
            return (
              <li
                key={s.num}
                className={`setup-step ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                aria-current={isActive ? 'step' : undefined}
              >
                {isDone ? <Icon name="check" size={14} /> : <span>{idx + 1}.</span>}
                <span>{s.label}</span>
              </li>
            );
          })}
        </ol>

        {error && (
          <div className="callout error" role="alert">
            <span>{error}</span>
            <button type="button" className="ghost small" onClick={() => setError(null)}>
              Fechar
            </button>
          </div>
        )}

        {/* PASSO 1 — PERFIL */}
        {step === 1 && (
          <div>
            <h1 style={{ marginBottom: 6 }}>Seu perfil</h1>
            <p className="muted intro">
              Personalize como o Friendo organiza suas contas. Todos os dados permanecem salvos somente neste computador.
            </p>

            <div className="form-grid">
              <label htmlFor="setup-user-name">
                Nome completo
                <input
                  id="setup-user-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Ex.: João da Silva"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  required
                />
              </label>

              {enableBusiness && (
                <label htmlFor="setup-company-name">
                  Nome da empresa
                  <input
                    id="setup-company-name"
                    type="text"
                    autoComplete="organization"
                    placeholder="Ex.: Studio Criativo Ltda"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                  />
                </label>
              )}
            </div>

            <label className="check" htmlFor="setup-enable-business" style={{ marginTop: 4, marginBottom: 16 }}>
              <input
                id="setup-enable-business"
                type="checkbox"
                checked={enableBusiness}
                onChange={(e) => setEnableBusiness(e.target.checked)}
              />
              <span>Usar controle Pessoal + Empresarial separados</span>
            </label>

            <fieldset>
              <legend>CPF e CNPJ opcionais (somente local)</legend>
              <p className="muted" style={{ marginBottom: 12 }}>
                Ficam guardados apenas no seu PC para reconhecer automaticamente transferências entre suas próprias contas.
              </p>
              <div className="form-grid">
                <label htmlFor="setup-cpf">
                  CPF (opcional)
                  <input
                    id="setup-cpf"
                    type="text"
                    inputMode="numeric"
                    placeholder="000.000.000-00"
                    value={cpf}
                    onChange={(e) => setCpf(formatCpfPreview(e.target.value))}
                  />
                </label>
                {enableBusiness && (
                  <label htmlFor="setup-cnpj">
                    CNPJ (opcional)
                    <input
                      id="setup-cnpj"
                      type="text"
                      inputMode="numeric"
                      placeholder="00.000.000/0001-00"
                      value={cnpj}
                      onChange={(e) => setCnpj(formatCnpjPreview(e.target.value))}
                    />
                  </label>
                )}
              </div>
            </fieldset>
          </div>
        )}

        {/* PASSO 2 — CONTAS BANCÁRIAS E CARTEIRAS */}
        {step === 2 && (
          <div>
            <div className="section-actions" style={{ marginBottom: 10 }}>
              <div>
                <h1 style={{ marginBottom: 4 }}>Contas bancárias e carteiras</h1>
                <p className="muted">
                  Clique nos bancos que você usa para adicionar. Cartões de crédito serão configurados no próximo passo.
                </p>
              </div>
              {enableBusiness && (
                <button
                  type="button"
                  className={hasOfficeCashBox ? 'ghost small' : 'primary small'}
                  onClick={addBusinessCashBox}
                >
                  <Icon name="banknote" size={15} />
                  {hasOfficeCashBox ? 'Adicionar outro Caixa Físico (PJ)' : 'Adicionar Caixa Físico (PJ)'}
                </button>
              )}
            </div>

            {existingAccounts.filter((a) => a.kind !== 'cartao_credito').length > 0 && (
              <div className="callout info" style={{ marginBottom: 14 }}>
                Você já possui {existingAccounts.filter((a) => a.kind !== 'cartao_credito').length} conta(s) cadastrada(s).
                As contas adicionadas abaixo serão somadas às existentes.
              </div>
            )}

            <div className="actions" style={{ marginBottom: 10 }}>
              <input
                type="search"
                aria-label="Buscar banco ou carteira"
                placeholder={`Buscar entre ${BANK_CATALOG.length} bancos e carteiras...`}
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
                style={{ maxWidth: 300 }}
              />
              <div className="actions" style={{ gap: 6 }}>
                {(
                  [
                    ['populares', 'Populares'],
                    ['todos', `Todos (${BANK_CATALOG.length})`],
                    ['tradicional', 'Tradicionais'],
                    ['digital', 'Digitais'],
                    ['pj_maquininha', 'PJ / Maquininhas'],
                    ['beneficios', 'Benefícios'],
                    ['dinheiro', 'Dinheiro'],
                  ] as Array<[BankFilter, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={bankFilter === id && !bankSearch ? 'primary small' : 'ghost small'}
                    onClick={() => {
                      setBankSearch('');
                      setBankFilter(id);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bank-picker-grid" role="group" aria-label="Catálogo de instituições financeiras">
              {filteredBanks.map((bank) => {
                const count = accounts.filter((a) => a.institutionSlug === bank.slug).length;
                return (
                  <button
                    key={bank.slug}
                    type="button"
                    className={`bank-tile ${count > 0 ? 'selected' : ''}`}
                    onClick={() => addBankAccount(bank)}
                    title={`Adicionar ${bank.name} (${BANK_GROUP_LABELS[bank.group]})`}
                  >
                    <BankLogo slug={bank.slug} size="sm" />
                    <span>{bank.shortName}</span>
                    {count > 0 && (
                      <span className="tab-count" style={{ marginLeft: 'auto' }}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {accounts.length === 0 ? (
              <div className="callout info">
                Selecione acima os bancos, carteiras digitais ou dinheiro em espécie que você utiliza. Você também pode cadastrar contas depois na aba Contas.
              </div>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                <h3>Contas adicionadas ({accounts.length})</h3>
                {accounts.map((acc) => (
                  <div
                    key={acc.uid}
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                      background: 'var(--surface-2)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                      <BankLogo slug={acc.institutionSlug} size="sm" />
                      <strong style={{ flex: 1 }}>{acc.name || 'Nova conta'}</strong>
                      {enableBusiness && (
                        <Tag tone={acc.owner === 'pj' ? 'pj' : 'pf'}>
                          {acc.owner === 'pj' ? 'Empresarial' : 'Pessoal'}
                        </Tag>
                      )}
                      <button
                        type="button"
                        className="ghost icon"
                        aria-label={`Remover conta ${acc.name}`}
                        onClick={() => setAccounts((prev) => prev.filter((item) => item.uid !== acc.uid))}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>

                    <div className={enableBusiness ? 'form-grid-3' : 'form-grid'}>
                      <label htmlFor={`acc-name-${acc.uid}`}>
                        Nome da conta
                        <input
                          id={`acc-name-${acc.uid}`}
                          type="text"
                          value={acc.name}
                          onChange={(e) =>
                            setAccounts((prev) =>
                              prev.map((item) => (item.uid === acc.uid ? { ...item, name: e.target.value } : item)),
                            )
                          }
                        />
                      </label>

                      {enableBusiness && (
                        <label htmlFor={`acc-owner-${acc.uid}`}>
                          Escopo
                          <select
                            id={`acc-owner-${acc.uid}`}
                            value={acc.owner}
                            onChange={(e) =>
                              setAccounts((prev) =>
                                prev.map((item) =>
                                  item.uid === acc.uid ? { ...item, owner: e.target.value as OwnerScope } : item,
                                ),
                              )
                            }
                          >
                            <option value="pessoal">Pessoal (PF)</option>
                            <option value="pj">Empresarial (PJ)</option>
                          </select>
                        </label>
                      )}

                      <label htmlFor={`acc-kind-${acc.uid}`}>
                        Tipo
                        <select
                          id={`acc-kind-${acc.uid}`}
                          value={acc.kind}
                          onChange={(e) =>
                            setAccounts((prev) =>
                              prev.map((item) =>
                                item.uid === acc.uid
                                  ? { ...item, kind: e.target.value as DraftAccount['kind'] }
                                  : item,
                              ),
                            )
                          }
                        >
                          {ACCOUNT_KIND_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div style={{ maxWidth: 220 }}>
                      <label htmlFor={`acc-bal-${acc.uid}`} style={{ marginBottom: 0 }}>
                        Saldo inicial opcional (R$)
                        <input
                          id={`acc-bal-${acc.uid}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="0,00"
                          value={acc.openingBalanceStr}
                          onChange={(e) =>
                            setAccounts((prev) =>
                              prev.map((item) =>
                                item.uid === acc.uid ? { ...item, openingBalanceStr: e.target.value } : item,
                              ),
                            )
                          }
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PASSO 3 — CARTÕES DE CRÉDITO */}
        {step === 3 && (
          <div>
            <h1 style={{ marginBottom: 4 }}>Cartões de crédito (pós-pagos)</h1>
            <p className="muted intro">
              Adicione quantos cartões quiser (ou avance sem cadastrar agora). O limite usado e as faturas futuras são acompanhados separadamente do saldo em conta.
            </p>

            <div style={{ marginBottom: 10, maxWidth: 300 }}>
              <input
                type="search"
                aria-label="Buscar banco emissor do cartão"
                placeholder="Buscar emissor do cartão..."
                value={cardBankSearch}
                onChange={(e) => setCardBankSearch(e.target.value)}
              />
            </div>

            <div className="bank-picker-grid" role="group" aria-label="Bancos emissores de cartão">
              {filteredCardBanks.map((bank) => {
                const count = cards.filter((c) => c.institutionSlug === bank.slug).length;
                return (
                  <button
                    key={bank.slug}
                    type="button"
                    className={`bank-tile ${count > 0 ? 'selected' : ''}`}
                    onClick={() => addCreditCard(bank)}
                  >
                    <BankLogo slug={bank.slug} size="sm" />
                    <span>{bank.shortName}</span>
                    {count > 0 && (
                      <span className="tab-count" style={{ marginLeft: 'auto' }}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {cards.length === 0 ? (
              <div className="callout info">
                Nenhum cartão adicionado ainda. Se não utiliza cartão de crédito ou prefere configurar depois, clique em Avançar.
              </div>
            ) : (
              <div className="stack" style={{ gap: 12 }}>
                <h3>Cartões adicionados ({cards.length})</h3>
                {cards.map((card) => (
                  <div
                    key={card.uid}
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                      background: 'var(--surface-2)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                      <BankLogo slug={card.institutionSlug} size="sm" />
                      <strong style={{ flex: 1 }}>{card.name || 'Cartão de crédito'}</strong>
                      {enableBusiness && (
                        <Tag tone={card.owner === 'pj' ? 'pj' : 'pf'}>
                          {card.owner === 'pj' ? 'Empresarial' : 'Pessoal'}
                        </Tag>
                      )}
                      <button
                        type="button"
                        className="ghost icon"
                        aria-label={`Remover cartão ${card.name}`}
                        onClick={() => setCards((prev) => prev.filter((item) => item.uid !== card.uid))}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>

                    <div className="form-grid-3">
                      <label htmlFor={`card-name-${card.uid}`}>
                        Nome do cartão
                        <input
                          id={`card-name-${card.uid}`}
                          type="text"
                          value={card.name}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((item) => (item.uid === card.uid ? { ...item, name: e.target.value } : item)),
                            )
                          }
                        />
                      </label>

                      {enableBusiness && (
                        <label htmlFor={`card-owner-${card.uid}`}>
                          Escopo
                          <select
                            id={`card-owner-${card.uid}`}
                            value={card.owner}
                            onChange={(e) =>
                              setCards((prev) =>
                                prev.map((item) =>
                                  item.uid === card.uid ? { ...item, owner: e.target.value as OwnerScope } : item,
                                ),
                              )
                            }
                          >
                            <option value="pessoal">Pessoal (PF)</option>
                            <option value="pj">Empresarial (PJ)</option>
                          </select>
                        </label>
                      )}

                      <label htmlFor={`card-brand-${card.uid}`}>
                        Bandeira
                        <select
                          id={`card-brand-${card.uid}`}
                          value={card.cardBrand}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((item) =>
                                item.uid === card.uid ? { ...item, cardBrand: e.target.value as CardBrand } : item,
                              ),
                            )
                          }
                        >
                          {CARD_BRAND_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="form-grid-3">
                      <label htmlFor={`card-last4-${card.uid}`}>
                        Últimos 4 dígitos (opcional)
                        <input
                          id={`card-last4-${card.uid}`}
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          placeholder="1234"
                          value={card.lastFour}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((item) =>
                                item.uid === card.uid
                                  ? { ...item, lastFour: onlyDigits(e.target.value).slice(0, 4) }
                                  : item,
                              ),
                            )
                          }
                        />
                      </label>

                      <label htmlFor={`card-limit-${card.uid}`}>
                        Limite total (R$)
                        <input
                          id={`card-limit-${card.uid}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="3.000,00"
                          value={card.creditLimitStr}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((item) =>
                                item.uid === card.uid ? { ...item, creditLimitStr: e.target.value } : item,
                              ),
                            )
                          }
                        />
                      </label>

                      <label htmlFor={`card-used-${card.uid}`}>
                        Fatura atual em aberto (opcional)
                        <input
                          id={`card-used-${card.uid}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="0,00"
                          value={card.initialUsedStr}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((item) =>
                                item.uid === card.uid ? { ...item, initialUsedStr: e.target.value } : item,
                              ),
                            )
                          }
                        />
                      </label>
                    </div>

                    <div className="form-grid-3">
                      <label htmlFor={`card-close-${card.uid}`} style={{ marginBottom: 0 }}>
                        Dia de fechamento
                        <input
                          id={`card-close-${card.uid}`}
                          type="number"
                          min={1}
                          max={31}
                          value={card.closingDay}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((item) => (item.uid === card.uid ? { ...item, closingDay: e.target.value } : item)),
                            )
                          }
                        />
                      </label>

                      <label htmlFor={`card-due-${card.uid}`} style={{ marginBottom: 0 }}>
                        Dia de vencimento
                        <input
                          id={`card-due-${card.uid}`}
                          type="number"
                          min={1}
                          max={31}
                          value={card.dueDay}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((item) => (item.uid === card.uid ? { ...item, dueDay: e.target.value } : item)),
                            )
                          }
                        />
                      </label>

                      <label htmlFor={`card-payacc-${card.uid}`} style={{ marginBottom: 0 }}>
                        Conta padrão de pagamento
                        <select
                          id={`card-payacc-${card.uid}`}
                          value={card.paymentAccountRef}
                          onChange={(e) =>
                            setCards((prev) =>
                              prev.map((item) =>
                                item.uid === card.uid ? { ...item, paymentAccountRef: e.target.value } : item,
                              ),
                            )
                          }
                        >
                          <option value="">Escolher na hora de pagar</option>
                          {availableBankAccounts.map((a) => (
                            <option key={a.ref} value={a.ref}>
                              {a.name} ({a.owner === 'pj' ? 'PJ' : 'PF'})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PASSO 4 — CONECTAR ANTIGRAVITY */}
        {step === 4 && (
          <div>
            <div className="callout good">
              <strong>Configuração concluída com sucesso!</strong>
              <div style={{ marginTop: 4 }}>
                Suas contas e preferências foram salvas localmente neste computador.
              </div>
            </div>

            <h1 style={{ marginBottom: 6 }}>Conectar Antigravity (opcional)</h1>
            <p className="muted intro">
              Quer mandar prints de recibos, faturas ou extratos para o Antigravity e deixar a IA lançar direto no seu Friendo Finanças? Ative o comando local e copie o prompt pronto abaixo.
            </p>

            <div className="actions" style={{ marginBottom: 12 }}>
              <Tag tone={codexInfo?.cliAvailableInPath ? 'good' : 'warning'}>
                <Icon name="terminal" size={13} />
                {codexInfo?.cliCommand || 'friendo-cli'}{' '}
                {codexInfo?.cliAvailableInPath ? '· Ativo no PATH' : '· Ainda não ativado no PATH'}
              </Tag>
              {codexInfo?.apiRunning && (
                <Tag tone="info">API local ativa em {codexInfo.apiUrl}</Tag>
              )}
            </div>

            <div className="actions" style={{ marginBottom: 14 }}>
              <button type="button" onClick={handleEnsureCli} disabled={cliBusy}>
                <Icon name="terminal" size={16} />
                {cliBusy ? 'Ativando...' : 'Ativar friendo-cli no Windows'}
              </button>
              <button type="button" className="primary" onClick={handleCopyPrompt}>
                <Icon name="copy" size={16} />
                Copiar prompt pronto para o Antigravity
              </button>
              <button type="button" className="ghost" onClick={handleExportGuide}>
                <Icon name="download" size={16} />
                Salvar guia em arquivo
              </button>
            </div>

            {codexNotice && (
              <div className="callout info" role="status" aria-live="polite">
                {codexNotice}
              </div>
            )}

            {codexInfo?.readyPrompt && (
              <details open>
                <summary style={{ marginBottom: 8 }}>Prévia do prompt pronto (já com suas contas reais)</summary>
                <div className="code-box">{codexInfo.readyPrompt}</div>
              </details>
            )}
          </div>
        )}

        <footer className="setup-footer">
          <div>
            {step > 1 && step < 4 && (
              <button type="button" className="ghost" onClick={handleBack} disabled={saving}>
                <Icon name="back" size={16} />
                Voltar
              </button>
            )}
          </div>
          <div className="actions">
            {step < 4 ? (
              <button type="button" className="primary" onClick={handleNext} disabled={saving}>
                {saving
                  ? 'Salvando configuração...'
                  : step === 3
                    ? 'Concluir e continuar'
                    : 'Avançar'}
                {!saving && <Icon name="arrow" size={16} />}
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                onClick={() => void onFinished()}
              >
                Abrir meu Friendo Finanças
                <Icon name="arrow" size={16} />
              </button>
            )}
          </div>
        </footer>
      </main>
    </div>
  );
}

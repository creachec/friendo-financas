import React, { useEffect, useMemo, useState } from 'react';
import { BANK_CATALOG, BANK_GROUP_LABELS, type BankGroup } from '@shared/banks';
import type {
  AccountInput,
  AccountKind,
  AccountView,
  BillView,
  CardBrand,
  CreditCardSummary,
  GoalView,
  InvoiceCycleSummary,
  LoanView,
  OwnerScope,
  TxType,
  TxView,
} from '@shared/types';
import {
  bestPurchaseDayFor,
  computeInvoiceMonth,
  formatInputBRL,
  fullDate,
  money,
  monthLabel,
  monthShort,
  onlyDigits,
  parseMoneyToCents,
  plural,
  shiftMonth,
  splitInstallments,
  todayIso,
} from '@shared/format';
import { useApp } from '../context';
import { BankLogo } from './BankLogo';
import { ConfirmButton, Icon, Modal, Segmented, Stat, Tag } from './Primitives';

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  conta_corrente: 'Conta corrente',
  poupanca: 'Poupança',
  carteira_digital: 'Carteira digital',
  dinheiro: 'Dinheiro / Caixa físico',
  beneficios: 'Vale / Benefícios',
  cartao_credito: 'Cartão de crédito',
};

const CARD_BRAND_OPTIONS: Array<{ id: CardBrand; label: string }> = [
  { id: 'visa', label: 'Visa' },
  { id: 'mastercard', label: 'Mastercard' },
  { id: 'elo', label: 'Elo' },
  { id: 'amex', label: 'American Express' },
  { id: 'hipercard', label: 'Hipercard' },
  { id: 'outro', label: 'Outra' },
];

const TX_TYPE_LABELS: Record<TxType, string> = {
  despesa: 'Despesa',
  receita: 'Receita',
  transferencia_interna: 'Transferência interna',
  retirada_prolabore: 'Retirada / Pró-labore',
  pagamento_fatura: 'Pagamento de fatura',
  estorno: 'Estorno',
};

// ============================================================================
// 1. ManualTxModal
// ============================================================================
export function ManualTxModal({
  defaultAccountSlug,
  defaultType,
  onClose,
}: {
  defaultAccountSlug?: string;
  defaultType?:
    | 'despesa'
    | 'receita'
    | 'transferencia_interna'
    | 'retirada_prolabore'
    | 'estorno';
  onClose: () => void;
}) {
  const { data, scope, reload, notify, fail } = useApp();
  const [allAccounts, setAllAccounts] = useState<AccountView[]>(data.summary.accounts);

  useEffect(() => {
    let active = true;
    window.friendoApi.accounts
      .list('all')
      .then((list) => {
        if (active) setAllAccounts(list);
      })
      .catch(() => {
        // mantém lista do escopo atual como fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const activeAccounts = useMemo(
    () => allAccounts.filter((a) => !a.archived),
    [allAccounts],
  );
  const bankAccounts = useMemo(
    () => activeAccounts.filter((a) => a.kind !== 'cartao_credito'),
    [activeAccounts],
  );

  const [type, setType] = useState<
    'despesa' | 'receita' | 'transferencia_interna' | 'retirada_prolabore' | 'estorno'
  >(defaultType ?? 'despesa');

  const [accountSlug, setAccountSlug] = useState<string>(() => {
    if (defaultAccountSlug && activeAccounts.some((a) => a.slug === defaultAccountSlug)) {
      return defaultAccountSlug;
    }
    if (defaultType === 'retirada_prolabore') {
      return (
        bankAccounts.find((a) => a.owner === 'pj')?.slug ??
        bankAccounts[0]?.slug ??
        activeAccounts[0]?.slug ??
        ''
      );
    }
    return activeAccounts[0]?.slug ?? '';
  });

  const [destAccountSlug, setDestAccountSlug] = useState<string>(() => {
    if (defaultType === 'retirada_prolabore') {
      return (
        bankAccounts.find((a) => a.owner === 'pessoal')?.slug ??
        bankAccounts[1]?.slug ??
        ''
      );
    }
    return bankAccounts.find((a) => a.slug !== defaultAccountSlug)?.slug ?? '';
  });

  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [notes, setNotes] = useState('');

  // Parcelamento em cartão de crédito
  const [installmentsCount, setInstallmentsCount] = useState(1);
  const [installmentAmountMode, setInstallmentAmountMode] = useState<
    'total' | 'per_installment'
  >('total');
  const [invoiceMonthOverride, setInvoiceMonthOverride] = useState('');
  const [saving, setSaving] = useState(false);

  const isTransferLike =
    type === 'transferencia_interna' || type === 'retirada_prolabore';

  useEffect(() => {
    if (!isTransferLike) return;
    if (type === 'retirada_prolabore') {
      const pjAcc = bankAccounts.find((a) => a.owner === 'pj');
      const pfAcc = bankAccounts.find((a) => a.owner === 'pessoal');
      if (pjAcc && !bankAccounts.some((a) => a.slug === accountSlug && a.owner === 'pj')) {
        setAccountSlug(pjAcc.slug);
      }
      if (pfAcc && (!destAccountSlug || destAccountSlug === (pjAcc?.slug ?? accountSlug) || !bankAccounts.some((a) => a.slug === destAccountSlug && a.owner === 'pessoal'))) {
        setDestAccountSlug(pfAcc.slug);
      }
    } else {
      let nextOrigin = accountSlug;
      if (!bankAccounts.some((a) => a.slug === accountSlug) && bankAccounts[0]) {
        nextOrigin = bankAccounts[0].slug;
        setAccountSlug(nextOrigin);
      }
      if (!destAccountSlug || destAccountSlug === nextOrigin || !bankAccounts.some((a) => a.slug === destAccountSlug)) {
        const other = bankAccounts.find((a) => a.slug !== nextOrigin);
        if (other) setDestAccountSlug(other.slug);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, bankAccounts]);

  const selectedAccount = useMemo(
    () => activeAccounts.find((a) => a.slug === accountSlug) ?? null,
    [activeAccounts, accountSlug],
  );
  const isCreditCard = !isTransferLike && selectedAccount?.kind === 'cartao_credito';

  const autoInvoiceMonth = useMemo(() => {
    if (!isCreditCard || !selectedAccount) return '';
    const closing = selectedAccount.closingDay ?? 10;
    const due = selectedAccount.dueDay ?? 17;
    return computeInvoiceMonth(date, closing, due);
  }, [isCreditCard, selectedAccount, date]);

  const installmentPreview = useMemo(() => {
    if (!isCreditCard) return null;
    const startMonth = invoiceMonthOverride || autoInvoiceMonth;
    if (!startMonth) return null;
    const parsedCents = Math.abs(parseMoneyToCents(amountText));
    const endMonth = shiftMonth(startMonth, Math.max(1, installmentsCount) - 1);
    const startLabel = `${monthShort(startMonth)}/${startMonth.slice(2, 4)}`;
    const endLabel = `${monthShort(endMonth)}/${endMonth.slice(2, 4)}`;

    if (installmentsCount <= 1) {
      return parsedCents > 0
        ? `Entra à vista (${money(parsedCents)}) na fatura de ${startLabel}.`
        : `Entra à vista na fatura de ${startLabel}.`;
    }
    if (parsedCents <= 0) {
      return `${installmentsCount} parcelas nas faturas de ${startLabel} a ${endLabel}.`;
    }
    if (installmentAmountMode === 'per_installment') {
      const totalCents = parsedCents * installmentsCount;
      return `${installmentsCount}x de ${money(parsedCents)} nas faturas de ${startLabel} a ${endLabel} (total ${money(totalCents)}).`;
    }
    const parts = splitInstallments(parsedCents, installmentsCount);
    return `${installmentsCount}x de ${money(parts[parts.length - 1])} nas faturas de ${startLabel} a ${endLabel} (total ${money(parsedCents)}).`;
  }, [
    isCreditCard,
    invoiceMonthOverride,
    autoInvoiceMonth,
    amountText,
    installmentsCount,
    installmentAmountMode,
  ]);

  const invoiceOptions = useMemo(() => {
    if (!autoInvoiceMonth) return [];
    return [-1, 0, 1, 2, 3].map((delta) => shiftMonth(autoInvoiceMonth, delta));
  }, [autoInvoiceMonth]);

  const typeOptions = useMemo(() => {
    const base: Array<{
      id: 'despesa' | 'receita' | 'transferencia_interna' | 'retirada_prolabore' | 'estorno';
      label: string;
    }> = [
      { id: 'despesa', label: 'Despesa' },
      { id: 'receita', label: 'Receita' },
      { id: 'transferencia_interna', label: 'Transferência' },
    ];
    if (data.profile.enableBusiness || defaultType === 'retirada_prolabore') {
      base.push({ id: 'retirada_prolabore', label: 'Pró-labore' });
    }
    base.push({ id: 'estorno', label: 'Estorno' });
    return base;
  }, [data.profile.enableBusiness, defaultType]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const rawCents = Math.abs(parseMoneyToCents(amountText));
    if (rawCents <= 0) {
      fail('Informe um valor maior que zero.');
      return;
    }
    if (!accountSlug) {
      fail('Selecione uma conta ou cartão.');
      return;
    }
    if (isTransferLike) {
      if (!destAccountSlug) {
        fail('Selecione a conta de destino.');
        return;
      }
      if (destAccountSlug === accountSlug) {
        fail('A conta de origem e a conta de destino precisam ser diferentes.');
        return;
      }
    }

    const signedCents =
      type === 'receita' || type === 'estorno' ? rawCents : -rawCents;

    setSaving(true);
    try {
      const res = await window.friendoApi.transactions.create({
        account: accountSlug,
        destinationAccount: isTransferLike ? destAccountSlug : null,
        amountCents: signedCents,
        date,
        type,
        description:
          description.trim() ||
          (type === 'retirada_prolabore'
            ? 'Retirada / Pró-labore'
            : type === 'transferencia_interna'
              ? 'Transferência entre contas'
              : 'Lançamento manual'),
        merchant: description.trim() || null,
        category: !isTransferLike && categorySlug ? categorySlug : null,
        notes: notes.trim() || null,
        origin: 'manual',
        invoiceMonth: isCreditCard ? invoiceMonthOverride || autoInvoiceMonth || null : null,
        installmentsCount: isCreditCard ? installmentsCount : 1,
        installmentAmountMode: isCreditCard ? installmentAmountMode : 'total',
      });
      await reload();
      if (res.status === 'duplicado' || res.status === 'ja_no_extrato') {
        notify(res.message);
      } else if (res.createdCount > 1) {
        notify(`${res.createdCount} parcelas registradas no cartão com sucesso.`);
      } else {
        notify('Movimentação registrada com sucesso.');
      }
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao salvar movimentação.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Lançar movimentação" onClose={onClose} wide>
      <form onSubmit={handleSubmit}>
        <div style={{ marginBottom: 14 }}>
          <Segmented
            label="Tipo de movimentação"
            value={type}
            onChange={(next) => setType(next)}
            options={typeOptions}
          />
        </div>

        {type === 'retirada_prolabore' && (
          <div className="callout info">
            Registra a saída da conta empresarial como <strong>Retirada / Pró-labore</strong> e a
            entrada automática na sua conta pessoal, mantendo PF e PJ certinhos sem inflar o saldo
            geral.
          </div>
        )}

        <div className="form-grid">
          <label>
            {isCreditCard && installmentsCount > 1 && installmentAmountMode === 'per_installment'
              ? 'Valor de cada parcela (R$)'
              : 'Valor (R$)'}
            <input
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 150,00"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              autoFocus
              required
            />
          </label>

          <label>
            Data
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </label>
        </div>

        {isTransferLike ? (
          <div className="form-grid">
            <label>
              Conta de origem
              <select
                value={accountSlug}
                onChange={(e) => setAccountSlug(e.target.value)}
                required
              >
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.slug}>
                    {acc.name} ({acc.owner === 'pj' ? 'PJ' : 'PF'})
                  </option>
                ))}
              </select>
            </label>

            <label>
              Conta de destino
              <select
                value={destAccountSlug}
                onChange={(e) => setDestAccountSlug(e.target.value)}
                required
              >
                <option value="">Escolha a conta...</option>
                {bankAccounts
                  .filter((a) => a.slug !== accountSlug)
                  .map((acc) => (
                    <option key={acc.id} value={acc.slug}>
                      {acc.name} ({acc.owner === 'pj' ? 'PJ' : 'PF'})
                    </option>
                  ))}
              </select>
            </label>
          </div>
        ) : (
          <div className="form-grid">
            <label>
              Conta ou cartão
              <select
                value={accountSlug}
                onChange={(e) => {
                  setAccountSlug(e.target.value);
                  setInstallmentsCount(1);
                  setInvoiceMonthOverride('');
                }}
                required
              >
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.slug}>
                    {acc.name} · {ACCOUNT_KIND_LABELS[acc.kind]}
                    {data.profile.enableBusiness && scope === 'all'
                      ? ` (${acc.owner === 'pj' ? 'PJ' : 'PF'})`
                      : ''}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Categoria
              <select
                value={categorySlug}
                onChange={(e) => setCategorySlug(e.target.value)}
              >
                <option value="">Automática pelas regras</option>
                {data.categories.map((cat) => (
                  <option key={cat.id} value={cat.slug}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {isCreditCard && (
          <fieldset>
            <legend>Parcelamento e fatura do cartão</legend>
            <div className="form-grid">
              <label>
                Parcelas
                <select
                  value={installmentsCount}
                  onChange={(e) => setInstallmentsCount(Number(e.target.value))}
                >
                  {Array.from({ length: 24 }, (_, idx) => idx + 1).map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? '1x à vista' : `${n}x parcelado`}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Fatura inicial
                <select
                  value={invoiceMonthOverride}
                  onChange={(e) => setInvoiceMonthOverride(e.target.value)}
                >
                  <option value="">
                    Automática ({autoInvoiceMonth ? `${monthShort(autoInvoiceMonth)}/${autoInvoiceMonth.slice(2, 4)}` : '—'})
                  </option>
                  {invoiceOptions.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {installmentsCount > 1 && (
              <div style={{ marginBottom: 10 }}>
                <Segmented
                  label="Modo do valor parcelado"
                  value={installmentAmountMode}
                  onChange={setInstallmentAmountMode}
                  options={[
                    { id: 'total', label: 'Valor informado é o total' },
                    { id: 'per_installment', label: 'Valor de cada parcela' },
                  ]}
                />
              </div>
            )}

            {installmentPreview && (
              <div className="callout info" style={{ marginBottom: 0 }}>
                {installmentPreview}
              </div>
            )}
          </fieldset>
        )}

        <label>
          Descrição / Estabelecimento
          <input
            type="text"
            placeholder={
              type === 'retirada_prolabore'
                ? 'Ex.: Pró-labore mensal'
                : type === 'receita'
                  ? 'Ex.: Recebimento de serviço'
                  : 'Ex.: Supermercado, Farmácia, Restaurante...'
            }
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>

        <label>
          Observações (opcional)
          <textarea
            rows={2}
            placeholder="Detalhes adicionais para lembrar depois..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" className="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={saving}>
            <Icon name="check" size={16} />
            {saving ? 'Salvando...' : 'Registrar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 2. TxDetailModal
// ============================================================================
export function TxDetailModal({ tx, onClose }: { tx: TxView; onClose: () => void }) {
  const { data, reload, notify, fail } = useApp();

  const [merchant, setMerchant] = useState(tx.merchant ?? tx.description ?? '');
  const [type, setType] = useState<TxType>(tx.type);
  const [categorySlug, setCategorySlug] = useState(tx.category?.slug ?? '');
  const [date, setDate] = useState(tx.date);
  const [amountText, setAmountText] = useState(formatInputBRL(tx.amountCents));
  const [invoiceMonth, setInvoiceMonth] = useState(tx.invoiceMonth ?? '');
  const [notes, setNotes] = useState(tx.notes ?? '');
  const [confirmNow, setConfirmNow] = useState(tx.status === 'a_revisar');
  const [learnRule, setLearnRule] = useState(false);
  const [rulePattern, setRulePattern] = useState(
    tx.merchant || tx.counterparty || tx.description || '',
  );
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const rawCents = Math.abs(parseMoneyToCents(amountText));
    if (rawCents <= 0) {
      fail('Informe um valor válido.');
      return;
    }

    const wasPositive = tx.amountCents > 0;
    let signedCents: number;
    if (type === 'receita' || type === 'estorno') {
      signedCents = rawCents;
    } else if (type === 'despesa' || type === 'pagamento_fatura') {
      signedCents = -rawCents;
    } else {
      signedCents = wasPositive ? rawCents : -rawCents;
    }

    setSaving(true);
    try {
      const res = await window.friendoApi.transactions.update(tx.id, {
        merchant: merchant.trim() || null,
        description: merchant.trim() || tx.description,
        type,
        category: categorySlug || null,
        date,
        amountCents: signedCents,
        invoiceMonth: tx.account.kind === 'cartao_credito' ? invoiceMonth || null : undefined,
        notes: notes.trim() || null,
        status: confirmNow ? 'confirmado' : tx.status,
        learn: learnRule,
        rulePattern: learnRule ? rulePattern.trim() || undefined : undefined,
        applyToSimilar: learnRule,
      });
      await reload();
      if (res.learnedRule) {
        const extra =
          res.appliedTo > 0
            ? ` e aplicada a ${plural(res.appliedTo, 'lançamento parecido', 'lançamentos parecidos')}`
            : '';
        notify(`Alterações salvas! Regra "${res.learnedRule.pattern}" aprendida${extra}.`);
      } else {
        notify('Lançamento atualizado.');
      }
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao atualizar lançamento.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setSaving(true);
    try {
      await window.friendoApi.transactions.remove(tx.id);
      await reload();
      notify('Lançamento excluído.');
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao excluir lançamento.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Detalhes do lançamento" onClose={onClose}>
      <div className="row" style={{ paddingTop: 0, marginBottom: 10 }}>
        <BankLogo slug={tx.account.institutionSlug} size="sm" />
        <div className="row-copy">
          <span className="row-title">{tx.account.name}</span>
          <span className="row-note">
            Origem: {tx.origin}
            {tx.installmentNumber != null && tx.installmentTotal != null && tx.installmentTotal > 1
              ? ` · Parcela ${tx.installmentNumber}/${tx.installmentTotal}`
              : ''}
          </span>
        </div>
        <Tag tone={tx.account.owner === 'pj' ? 'pj' : 'pf'}>
          {tx.account.owner === 'pj' ? 'PJ' : 'PF'}
        </Tag>
      </div>

      {tx.status === 'a_revisar' && tx.reviewReason && (
        <div className="callout">
          <strong>Atenção:</strong> {tx.reviewReason}
        </div>
      )}

      <form onSubmit={handleSave}>
        <label>
          Estabelecimento / Descrição
          <input
            type="text"
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            required
          />
        </label>

        <div className="form-grid">
          <label>
            Tipo
            <select value={type} onChange={(e) => setType(e.target.value as TxType)}>
              {(Object.keys(TX_TYPE_LABELS) as TxType[]).map((t) => (
                <option key={t} value={t}>
                  {TX_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>

          <label>
            Categoria
            <select
              value={categorySlug}
              onChange={(e) => setCategorySlug(e.target.value)}
            >
              <option value="">Sem categoria</option>
              {data.categories.map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="check">
          <input
            type="checkbox"
            checked={learnRule}
            onChange={(e) => setLearnRule(e.target.checked)}
            disabled={!categorySlug}
          />
          <span>Aprender regra para lançamentos parecidos</span>
        </label>

        {learnRule && (
          <label>
            Texto da regra
            <input
              type="text"
              value={rulePattern}
              onChange={(e) => setRulePattern(e.target.value)}
              placeholder="Ex.: NOME DO ESTABELECIMENTO"
            />
          </label>
        )}

        <div className="form-grid">
          <label>
            Data
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </label>

          <label>
            Valor (R$)
            <input
              type="text"
              inputMode="decimal"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              required
            />
          </label>
        </div>

        {tx.account.kind === 'cartao_credito' && (
          <label>
            Fatura (AAAA-MM)
            <input
              type="month"
              value={invoiceMonth}
              onChange={(e) => setInvoiceMonth(e.target.value)}
            />
          </label>
        )}

        <label>
          Observações
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        {tx.status === 'a_revisar' && (
          <label className="check">
            <input
              type="checkbox"
              checked={confirmNow}
              onChange={(e) => setConfirmNow(e.target.checked)}
            />
            <span>Marcar lançamento como confirmado</span>
          </label>
        )}

        <div className="actions" style={{ marginTop: 14 }}>
          <ConfirmButton
            label="Excluir"
            confirmLabel="Confirmar exclusão"
            disabled={saving}
            onConfirm={handleDelete}
          />
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={saving}>
            <Icon name="check" size={16} />
            {saving ? 'Salvando...' : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 3. AccountModal (Regular Accounts & Post-Paid Credit Cards)
// ============================================================================
export function AccountModal({
  account,
  forceCreditCard,
  onClose,
}: {
  account: AccountView | null;
  forceCreditCard?: boolean;
  onClose: () => void;
}) {
  const { data, scope, reload, notify, fail } = useApp();

  const initialKind: AccountKind =
    account?.kind ?? (forceCreditCard ? 'cartao_credito' : 'conta_corrente');

  const [name, setName] = useState(account?.name ?? '');
  const [institutionSlug, setInstitutionSlug] = useState(
    account?.institutionSlug ?? 'nubank',
  );
  const [kind, setKind] = useState<AccountKind>(initialKind);
  const [owner, setOwner] = useState<OwnerScope>(
    account?.owner ?? (scope === 'pj' ? 'pj' : 'pessoal'),
  );
  const [openingBalanceText, setOpeningBalanceText] = useState(
    account ? formatInputBRL(account.openingBalanceCents) : '0,00',
  );
  const [openingDate, setOpeningDate] = useState(account?.openingDate ?? todayIso());
  const [notes, setNotes] = useState(account?.notes ?? '');

  // Campos específicos de cartão de crédito
  const [creditLimitText, setCreditLimitText] = useState(
    account?.creditLimitCents != null ? formatInputBRL(account.creditLimitCents) : '',
  );
  const [closingDay, setClosingDay] = useState<number>(account?.closingDay ?? 10);
  const [dueDay, setDueDay] = useState<number>(account?.dueDay ?? 17);
  const [cardBrand, setCardBrand] = useState<CardBrand>(account?.cardBrand ?? 'mastercard');
  const [lastFour, setLastFour] = useState(account?.lastFour ?? '');
  const [paymentAccountId, setPaymentAccountId] = useState<string>(
    account?.paymentAccountId ? String(account.paymentAccountId) : '',
  );
  const [initialUsedText, setInitialUsedText] = useState('');

  const [bankSearch, setBankSearch] = useState('');
  const [bankGroup, setBankGroup] = useState<'all' | BankGroup>('all');
  const [saving, setSaving] = useState(false);

  const isCreditCard = kind === 'cartao_credito';

  const [allAccounts, setAllAccounts] = useState<AccountView[]>(data.summary.accounts);

  useEffect(() => {
    let active = true;
    window.friendoApi.accounts
      .list('all')
      .then((list) => {
        if (active) setAllAccounts(list);
      })
      .catch(() => {
        // fallback para contas do contexto
      });
    return () => {
      active = false;
    };
  }, []);

  const bankPaymentAccounts = useMemo(
    () =>
      allAccounts.filter(
        (a) => !a.archived && a.kind !== 'cartao_credito' && a.kind !== 'beneficios',
      ),
    [allAccounts],
  );

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    return BANK_CATALOG.filter((b) => {
      if (bankGroup !== 'all' && b.group !== bankGroup) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.shortName.toLowerCase().includes(q) ||
        b.slug.toLowerCase().includes(q)
      );
    });
  }, [bankSearch, bankGroup]);

  function handleSelectBank(slug: string, bankName: string, shortName: string) {
    setInstitutionSlug(slug);
    if (!account && !name.trim()) {
      setName(isCreditCard ? `Cartão ${shortName}` : bankName);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      fail('Dê um nome para a conta ou cartão.');
      return;
    }

    const payload: AccountInput = {
      name: cleanName,
      institutionSlug,
      kind,
      owner: data.profile.enableBusiness ? owner : 'pessoal',
      restricted: kind === 'beneficios',
      notes: notes.trim() || undefined,
    };

    if (isCreditCard) {
      const limitCents = Math.abs(parseMoneyToCents(creditLimitText));
      if (limitCents <= 0) {
        fail('Informe o limite total do cartão.');
        return;
      }
      payload.creditLimitCents = limitCents;
      payload.closingDay = Math.max(1, Math.min(31, Math.trunc(closingDay) || 10));
      payload.dueDay = Math.max(1, Math.min(31, Math.trunc(dueDay) || 17));
      payload.cardBrand = cardBrand;
      payload.lastFour = onlyDigits(lastFour).slice(-4) || null;
      payload.paymentAccountId = paymentAccountId ? Number(paymentAccountId) : null;
      if (!account) {
        const usedCents = Math.abs(parseMoneyToCents(initialUsedText));
        if (usedCents > 0) payload.initialUsedLimitCents = usedCents;
      }
    } else {
      payload.openingBalanceCents = parseMoneyToCents(openingBalanceText);
      payload.openingDate = openingDate || null;
    }

    setSaving(true);
    try {
      if (account) {
        await window.friendoApi.accounts.update(account.id, payload);
        notify(`"${cleanName}" atualizado com sucesso.`);
      } else {
        await window.friendoApi.accounts.create(payload);
        notify(`"${cleanName}" criado com sucesso.`);
      }
      await reload();
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao salvar conta.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleArchive() {
    if (!account) return;
    setSaving(true);
    try {
      await window.friendoApi.accounts.update(account.id, {
        archived: !account.archived,
      });
      await reload();
      notify(account.archived ? `"${account.name}" reativado.` : `"${account.name}" arquivado.`);
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao arquivar conta.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    if (!account) return;
    setSaving(true);
    try {
      const res = await window.friendoApi.accounts.remove(account.id);
      if (!res.ok) {
        fail(
          res.error ||
            'Esta conta possui lançamentos vinculados. Use a opção "Arquivar" para ocultá-la sem perder o histórico.',
        );
        return;
      }
      await reload();
      notify(`"${account.name}" excluído.`);
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao excluir conta.');
    } finally {
      setSaving(false);
    }
  }

  const modalTitle = account
    ? isCreditCard
      ? `Editar cartão — ${account.name}`
      : `Editar conta — ${account.name}`
    : isCreditCard
      ? 'Novo cartão de crédito'
      : 'Nova conta bancária';

  return (
    <Modal title={modalTitle} onClose={onClose} wide>
      <form onSubmit={handleSubmit}>
        <fieldset>
          <legend>Instituição financeira</legend>
          <div className="form-grid" style={{ marginBottom: 10 }}>
            <input
              type="search"
              placeholder="Buscar banco, carteira ou maquininha..."
              value={bankSearch}
              onChange={(e) => setBankSearch(e.target.value)}
            />
            <select
              value={bankGroup}
              onChange={(e) => setBankGroup(e.target.value as 'all' | BankGroup)}
            >
              <option value="all">Todas as instituições</option>
              {(Object.keys(BANK_GROUP_LABELS) as BankGroup[]).map((g) => (
                <option key={g} value={g}>
                  {BANK_GROUP_LABELS[g]}
                </option>
              ))}
            </select>
          </div>

          <div
            className="bank-picker-grid"
            style={{ maxHeight: 196, overflowY: 'auto', padding: 2 }}
          >
            {filteredBanks.map((bank) => (
              <button
                key={bank.slug}
                type="button"
                className={`bank-tile ${institutionSlug === bank.slug ? 'selected' : ''}`}
                onClick={() => handleSelectBank(bank.slug, bank.name, bank.shortName)}
              >
                <BankLogo slug={bank.slug} size="sm" />
                <span>{bank.shortName}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="form-grid">
          <label>
            {isCreditCard ? 'Nome do cartão' : 'Nome da conta'}
            <input
              type="text"
              placeholder={isCreditCard ? 'Ex.: Cartão Principal' : 'Ex.: Conta Corrente'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>

          {!forceCreditCard && !account ? (
            <label>
              Tipo
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as AccountKind)}
              >
                {(Object.keys(ACCOUNT_KIND_LABELS) as AccountKind[]).map((k) => (
                  <option key={k} value={k}>
                    {ACCOUNT_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              Tipo
              <input type="text" value={ACCOUNT_KIND_LABELS[kind]} disabled />
            </label>
          )}
        </div>

        {data.profile.enableBusiness && (
          <div style={{ marginBottom: 14 }}>
            <span
              style={{
                display: 'block',
                color: 'var(--muted)',
                fontSize: 12.5,
                fontWeight: 500,
                marginBottom: 4,
              }}
            >
              Perfil
            </span>
            <Segmented
              label="Perfil da conta"
              value={owner}
              onChange={setOwner}
              options={[
                { id: 'pessoal', label: 'Pessoal (PF)' },
                { id: 'pj', label: 'Empresarial (PJ)' },
              ]}
            />
          </div>
        )}

        {isCreditCard ? (
          <>
            <div className="form-grid-3">
              <label>
                Limite total (R$)
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Ex.: 5.000,00"
                  value={creditLimitText}
                  onChange={(e) => setCreditLimitText(e.target.value)}
                  required
                />
              </label>

              <label>
                Dia de fechamento
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={closingDay}
                  onChange={(e) => setClosingDay(Number(e.target.value))}
                  required
                />
              </label>

              <label>
                Dia de vencimento
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={dueDay}
                  onChange={(e) => setDueDay(Number(e.target.value))}
                  required
                />
              </label>
            </div>

            <p className="muted" style={{ marginBottom: 12 }}>
              Melhor dia para compras: <strong>dia {bestPurchaseDayFor(closingDay)}</strong>.
            </p>

            <div className="form-grid-3">
              <label>
                Bandeira
                <select
                  value={cardBrand}
                  onChange={(e) => setCardBrand(e.target.value as CardBrand)}
                >
                  {CARD_BRAND_OPTIONS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Últimos 4 dígitos (opcional)
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="1234"
                  value={lastFour}
                  onChange={(e) => setLastFour(onlyDigits(e.target.value).slice(0, 4))}
                />
              </label>

              <label>
                Conta padrão de pagamento
                <select
                  value={paymentAccountId}
                  onChange={(e) => setPaymentAccountId(e.target.value)}
                >
                  <option value="">Escolher na hora de pagar</option>
                  {bankPaymentAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {!account && (
              <label>
                Valor já em aberto na fatura atual (R$, opcional)
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Ex.: 0,00"
                  value={initialUsedText}
                  onChange={(e) => setInitialUsedText(e.target.value)}
                />
              </label>
            )}
          </>
        ) : (
          <div className="form-grid">
            <label>
              Saldo inicial (R$)
              <input
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                value={openingBalanceText}
                onChange={(e) => setOpeningBalanceText(e.target.value)}
              />
            </label>

            <label>
              Data de referência do saldo
              <input
                type="date"
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
              />
            </label>
          </div>
        )}

        <label>
          Observações (opcional)
          <input
            type="text"
            placeholder="Anotação livre sobre esta conta..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        <div className="actions" style={{ marginTop: 14 }}>
          {account && (
            <>
              <button
                type="button"
                className="ghost"
                disabled={saving}
                onClick={handleToggleArchive}
              >
                {account.archived ? 'Reativar' : 'Arquivar'}
              </button>
              <ConfirmButton
                label="Excluir"
                confirmLabel="Confirmar exclusão"
                disabled={saving}
                onConfirm={handleRemove}
              />
            </>
          )}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={saving}>
            <Icon name="check" size={16} />
            {saving ? 'Salvando...' : account ? 'Salvar alterações' : 'Cadastrar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 4. PayInvoiceModal
// ============================================================================
export function PayInvoiceModal({
  card,
  invoiceMonth,
  onClose,
}: {
  card: CreditCardSummary;
  invoiceMonth: string;
  onClose: () => void;
}) {
  const { data, reload, notify, fail } = useApp();

  const fallbackInvoice = useMemo<InvoiceCycleSummary>(() => {
    const all = [
      ...card.pastInvoices,
      ...card.closedUnpaidInvoices,
      card.currentInvoice,
      ...card.upcomingInvoices,
    ];
    return all.find((inv) => inv.month === invoiceMonth) ?? card.currentInvoice;
  }, [card, invoiceMonth]);

  const [invoice, setInvoice] = useState<InvoiceCycleSummary>(fallbackInvoice);

  const [allAccounts, setAllAccounts] = useState<AccountView[]>(data.summary.accounts);

  useEffect(() => {
    let active = true;
    window.friendoApi.accounts
      .list('all')
      .then((list) => {
        if (active) setAllAccounts(list);
      })
      .catch(() => {
        // fallback para contas do contexto
      });
    return () => {
      active = false;
    };
  }, []);

  const bankAccounts = useMemo(
    () =>
      allAccounts.filter(
        (a) => !a.archived && a.kind !== 'cartao_credito' && a.kind !== 'beneficios',
      ),
    [allAccounts],
  );

  const [paymentAccountId, setPaymentAccountId] = useState<number>(() => {
    if (card.paymentAccountId) return card.paymentAccountId;
    return (
      bankAccounts.find((a) => a.owner === card.owner)?.id ??
      bankAccounts[0]?.id ??
      0
    );
  });

  useEffect(() => {
    if (bankAccounts.length === 0) return;
    if (!bankAccounts.some((a) => a.id === paymentAccountId)) {
      const preferred =
        (card.paymentAccountId &&
          bankAccounts.find((a) => a.id === card.paymentAccountId)?.id) ||
        bankAccounts.find((a) => a.owner === card.owner)?.id ||
        bankAccounts[0].id;
      setPaymentAccountId(preferred);
    }
  }, [bankAccounts, card.paymentAccountId, card.owner, paymentAccountId]);

  const [amountText, setAmountText] = useState(() =>
    formatInputBRL(
      fallbackInvoice.remainingCents > 0
        ? fallbackInvoice.remainingCents
        : fallbackInvoice.totalCents,
    ),
  );
  const [date, setDate] = useState(todayIso());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    window.friendoApi.cards
      .getInvoiceDetails(card.accountId, invoiceMonth)
      .then((res) => {
        if (!active) return;
        setInvoice(res.invoice);
        setAmountText(
          formatInputBRL(
            res.invoice.remainingCents > 0
              ? res.invoice.remainingCents
              : res.invoice.totalCents,
          ),
        );
      })
      .catch(() => {
        // mantém resumo já carregado
      });
    return () => {
      active = false;
    };
  }, [card.accountId, invoiceMonth]);

  const parsedPayCents = Math.abs(parseMoneyToCents(amountText));
  const isPartial =
    invoice.remainingCents > 0 && parsedPayCents > 0 && parsedPayCents < invoice.remainingCents;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!paymentAccountId) {
      fail('Cadastre ou selecione uma conta bancária para pagar a fatura.');
      return;
    }
    if (parsedPayCents <= 0) {
      fail('Informe um valor de pagamento maior que zero.');
      return;
    }
    setSaving(true);
    try {
      await window.friendoApi.cards.payInvoice({
        cardAccount: card.accountId,
        paymentAccount: paymentAccountId,
        invoiceMonth,
        amountCents: parsedPayCents,
        date,
        notes: notes.trim() || undefined,
      });
      await reload();
      notify(
        `Pagamento de ${money(parsedPayCents)} registrado na fatura ${monthLabel(invoiceMonth)} (${card.name}).`,
      );
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao registrar pagamento da fatura.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Pagar fatura — ${card.name}`} onClose={onClose}>
      <div className="stat-row plain">
        <Stat
          label="Fatura"
          value={monthLabel(invoiceMonth)}
          note={`Vence ${fullDate(invoice.dueDate)}`}
        />
        <Stat label="Total" value={money(invoice.totalCents)} />
        <Stat label="Já pago" value={money(invoice.paidCents)} tone="good" />
        <Stat
          label="Restante"
          value={money(invoice.remainingCents)}
          tone={invoice.remainingCents > 0 ? 'warn' : 'good'}
        />
      </div>

      <div className="callout info">
        O valor sai da conta bancária escolhida e libera seu limite do cartão na hora — sem contar
        as despesas duas vezes.
      </div>

      <form onSubmit={handleSubmit}>
        <label>
          Conta bancária que está pagando
          <select
            value={paymentAccountId}
            onChange={(e) => setPaymentAccountId(Number(e.target.value))}
            required
          >
            {bankAccounts.length === 0 ? (
              <option value={0}>Nenhuma conta bancária cadastrada</option>
            ) : (
              bankAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} · saldo {money(acc.balanceCents)}
                </option>
              ))
            )}
          </select>
        </label>

        <div className="form-grid">
          <label>
            Valor do pagamento (R$)
            <input
              type="text"
              inputMode="decimal"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              required
            />
          </label>

          <label>
            Data do pagamento
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </label>
        </div>

        {isPartial && (
          <div className="callout" style={{ marginBottom: 12 }}>
            <strong>Pagamento parcial:</strong> ainda restará{' '}
            <span className="money">{money(invoice.remainingCents - parsedPayCents)}</span> em
            aberto nesta fatura.
          </div>
        )}

        <label>
          Observações (opcional)
          <input
            type="text"
            placeholder="Ex.: Pago via Pix / débito automático"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          {invoice.remainingCents > 0 && parsedPayCents !== invoice.remainingCents && (
            <button
              type="button"
              className="link"
              onClick={() => setAmountText(formatInputBRL(invoice.remainingCents))}
            >
              Usar valor restante ({money(invoice.remainingCents)})
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            className="primary"
            disabled={saving || !paymentAccountId}
          >
            <Icon name="check" size={16} />
            {saving ? 'Registrando...' : 'Confirmar pagamento'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 5. BillModal
// ============================================================================
export function BillModal({ bill, onClose }: { bill: BillView | null; onClose: () => void }) {
  const { data, scope, reload, notify, fail } = useApp();

  const [name, setName] = useState(bill?.name ?? '');
  const [owner, setOwner] = useState<OwnerScope>(
    bill?.owner ?? (scope === 'pj' ? 'pj' : 'pessoal'),
  );
  const [categorySlug, setCategorySlug] = useState(bill?.category?.slug ?? '');
  const [accountSlug, setAccountSlug] = useState(bill?.account?.slug ?? '');
  const [amountText, setAmountText] = useState(
    bill?.amountCents != null ? formatInputBRL(bill.amountCents) : '',
  );
  const [dueDay, setDueDay] = useState(bill?.dueDay != null ? String(bill.dueDay) : '');
  const [active, setActive] = useState(bill?.active ?? true);
  const [notes, setNotes] = useState(bill?.notes ?? '');
  const [saving, setSaving] = useState(false);

  const activeAccounts = useMemo(
    () => data.summary.accounts.filter((a) => !a.archived),
    [data.summary.accounts],
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      fail('Informe o nome da conta fixa.');
      return;
    }
    const amountCents = amountText.trim()
      ? Math.abs(parseMoneyToCents(amountText))
      : null;
    const dueNum = dueDay.trim()
      ? Math.max(1, Math.min(31, Number(dueDay) || 1))
      : null;

    const payload = {
      name: name.trim(),
      owner: data.profile.enableBusiness ? owner : ('pessoal' as OwnerScope),
      category: categorySlug || null,
      account: accountSlug || null,
      amountCents,
      dueDay: dueNum,
      active,
      notes: notes.trim() || null,
    };

    setSaving(true);
    try {
      if (bill) {
        await window.friendoApi.bills.update(bill.id, payload);
        notify(`Conta fixa "${payload.name}" atualizada.`);
      } else {
        await window.friendoApi.bills.create(payload);
        notify(`Conta fixa "${payload.name}" criada.`);
      }
      await reload();
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao salvar conta fixa.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!bill) return;
    setSaving(true);
    try {
      await window.friendoApi.bills.remove(bill.id);
      await reload();
      notify(`Conta fixa "${bill.name}" excluída.`);
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao excluir conta fixa.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={bill ? 'Editar conta fixa' : 'Nova conta fixa'} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <label>
          Nome da conta
          <input
            type="text"
            placeholder="Ex.: Aluguel, Internet, Energia, DAS MEI..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>

        {data.profile.enableBusiness && (
          <div style={{ marginBottom: 12 }}>
            <Segmented
              label="Perfil da conta fixa"
              value={owner}
              onChange={setOwner}
              options={[
                { id: 'pessoal', label: 'Pessoal (PF)' },
                { id: 'pj', label: 'Empresarial (PJ)' },
              ]}
            />
          </div>
        )}

        <div className="form-grid">
          <label>
            Valor previsto (R$, opcional)
            <input
              type="text"
              inputMode="decimal"
              placeholder="Deixe vazio se variar"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
            />
          </label>

          <label>
            Dia de vencimento (1 a 31)
            <input
              type="number"
              min={1}
              max={31}
              placeholder="Ex.: 10"
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
            />
          </label>
        </div>

        <div className="form-grid">
          <label>
            Categoria
            <select value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)}>
              <option value="">Sem categoria</option>
              {data.categories.map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Conta ou cartão habitual
            <select value={accountSlug} onChange={(e) => setAccountSlug(e.target.value)}>
              <option value="">Qualquer conta</option>
              {activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.slug}>
                  {acc.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label>
          Observações (opcional)
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        {bill && (
          <label className="check">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            <span>Conta ativa no planejamento mensal</span>
          </label>
        )}

        <div className="actions" style={{ marginTop: 14 }}>
          {bill && (
            <ConfirmButton
              label="Excluir"
              confirmLabel="Confirmar exclusão"
              disabled={saving}
              onConfirm={handleDelete}
            />
          )}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={saving}>
            <Icon name="check" size={16} />
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 6. BudgetModal
// ============================================================================
export function BudgetModal({
  categorySlug,
  categoryName,
  limitCents,
  onClose,
}: {
  categorySlug: string;
  categoryName: string;
  limitCents: number | null;
  onClose: () => void;
}) {
  const { data, scope, month, reload, notify, fail } = useApp();

  const expenseCategories = useMemo(
    () => data.categories.filter((c) => c.kind === 'despesa'),
    [data.categories],
  );

  const [selectedSlug, setSelectedSlug] = useState(
    categorySlug || expenseCategories[0]?.slug || '',
  );
  const [owner, setOwner] = useState<OwnerScope>(scope === 'pj' ? 'pj' : 'pessoal');
  const [limitText, setLimitText] = useState(
    limitCents != null ? formatInputBRL(limitCents) : '',
  );
  const [applyDefault, setApplyDefault] = useState(true);
  const [saving, setSaving] = useState(false);

  const existingBudget = useMemo(
    () =>
      data.budgets.items.find(
        (b) => b.category.slug === selectedSlug && b.owner === owner,
      ) ?? null,
    [data.budgets.items, selectedSlug, owner],
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cents = Math.abs(parseMoneyToCents(limitText));
    if (!selectedSlug) {
      fail('Selecione uma categoria.');
      return;
    }
    if (cents <= 0) {
      fail('Informe um limite maior que zero.');
      return;
    }
    setSaving(true);
    try {
      await window.friendoApi.budgets.upsert({
        owner: data.profile.enableBusiness ? owner : 'pessoal',
        month,
        category: selectedSlug,
        limitCents: cents,
        applyDefault,
      });
      await reload();
      notify('Limite de orçamento salvo.');
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao salvar orçamento.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    if (!existingBudget) return;
    setSaving(true);
    try {
      await window.friendoApi.budgets.remove(existingBudget.id);
      await reload();
      notify('Limite removido deste mês.');
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao remover limite.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={categoryName ? `Limite — ${categoryName}` : 'Definir limite de orçamento'}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit}>
        {!categorySlug && (
          <label>
            Categoria
            <select
              value={selectedSlug}
              onChange={(e) => setSelectedSlug(e.target.value)}
              required
            >
              {expenseCategories.map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {data.profile.enableBusiness && scope === 'all' && (
          <div style={{ marginBottom: 12 }}>
            <Segmented
              label="Perfil do orçamento"
              value={owner}
              onChange={setOwner}
              options={[
                { id: 'pessoal', label: 'Pessoal (PF)' },
                { id: 'pj', label: 'Empresarial (PJ)' },
              ]}
            />
          </div>
        )}

        <label>
          Limite para {monthLabel(month)} (R$)
          <input
            type="text"
            inputMode="decimal"
            placeholder="Ex.: 800,00"
            value={limitText}
            onChange={(e) => setLimitText(e.target.value)}
            autoFocus
            required
          />
        </label>

        <label className="check">
          <input
            type="checkbox"
            checked={applyDefault}
            onChange={(e) => setApplyDefault(e.target.checked)}
          />
          <span>Manter este limite como padrão para os próximos meses</span>
        </label>

        <div className="actions" style={{ marginTop: 14 }}>
          {existingBudget && (
            <ConfirmButton
              label="Remover limite"
              confirmLabel="Confirmar"
              disabled={saving}
              onConfirm={handleRemove}
            />
          )}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={saving}>
            <Icon name="check" size={16} />
            {saving ? 'Salvando...' : 'Salvar limite'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 7. GoalModal
// ============================================================================
export function GoalModal({ goal, onClose }: { goal: GoalView | null; onClose: () => void }) {
  const { data, scope, reload, notify, fail } = useApp();

  const [name, setName] = useState(goal?.name ?? '');
  const [owner, setOwner] = useState<OwnerScope>(
    goal?.owner ?? (scope === 'pj' ? 'pj' : 'pessoal'),
  );
  const [kind, setKind] = useState<GoalView['kind']>(goal?.kind ?? 'reserva');
  const [targetText, setTargetText] = useState(
    goal ? formatInputBRL(goal.targetCents) : '',
  );
  const [savedText, setSavedText] = useState(
    goal ? formatInputBRL(goal.savedCents) : '0,00',
  );
  const [deadline, setDeadline] = useState(goal?.deadline ?? '');
  const [notes, setNotes] = useState(goal?.notes ?? '');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const targetCents = Math.abs(parseMoneyToCents(targetText));
    const savedCents = Math.max(0, parseMoneyToCents(savedText));
    if (!name.trim()) {
      fail('Dê um nome para a meta.');
      return;
    }
    if (targetCents <= 0) {
      fail('Informe o valor objetivo da meta.');
      return;
    }

    const payload = {
      name: name.trim(),
      owner: data.profile.enableBusiness ? owner : ('pessoal' as OwnerScope),
      kind,
      targetCents,
      savedCents,
      deadline: deadline || null,
      notes: notes.trim() || null,
    };

    setSaving(true);
    try {
      if (goal) {
        await window.friendoApi.goals.update(goal.id, payload);
        notify(`Meta "${payload.name}" atualizada.`);
      } else {
        await window.friendoApi.goals.create(payload);
        notify(`Meta "${payload.name}" criada.`);
      }
      await reload();
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao salvar meta.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!goal) return;
    setSaving(true);
    try {
      await window.friendoApi.goals.remove(goal.id);
      await reload();
      notify(`Meta "${goal.name}" excluída.`);
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao excluir meta.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={goal ? 'Editar meta' : 'Nova meta'} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <label>
          Nome da meta
          <input
            type="text"
            placeholder="Ex.: Reserva de emergência, Equipamento, Viagem..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>

        <div className="form-grid">
          <label>
            Tipo de meta
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as GoalView['kind'])}
            >
              <option value="reserva">Reserva de emergência</option>
              <option value="pessoal">Objetivo pessoal</option>
              <option value="equipamento">Equipamento / Trabalho</option>
              <option value="viagem">Viagem</option>
              <option value="outro">Outro</option>
            </select>
          </label>

          <label>
            Prazo (opcional)
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
            />
          </label>
        </div>

        {data.profile.enableBusiness && (
          <div style={{ marginBottom: 12 }}>
            <Segmented
              label="Perfil da meta"
              value={owner}
              onChange={setOwner}
              options={[
                { id: 'pessoal', label: 'Pessoal (PF)' },
                { id: 'pj', label: 'Empresarial (PJ)' },
              ]}
            />
          </div>
        )}

        <div className="form-grid">
          <label>
            Valor objetivo (R$)
            <input
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 5.000,00"
              value={targetText}
              onChange={(e) => setTargetText(e.target.value)}
              required
            />
          </label>

          <label>
            Já guardado (R$)
            <input
              type="text"
              inputMode="decimal"
              placeholder="0,00"
              value={savedText}
              onChange={(e) => setSavedText(e.target.value)}
            />
          </label>
        </div>

        <label>
          Observações (opcional)
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        <div className="actions" style={{ marginTop: 14 }}>
          {goal && (
            <ConfirmButton
              label="Excluir"
              confirmLabel="Confirmar exclusão"
              disabled={saving}
              onConfirm={handleDelete}
            />
          )}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={saving}>
            <Icon name="check" size={16} />
            {saving ? 'Salvando...' : 'Salvar meta'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 8. LoanModal
// ============================================================================
export function LoanModal({ loan, onClose }: { loan: LoanView | null; onClose: () => void }) {
  const { data, scope, reload, notify, fail } = useApp();

  const [name, setName] = useState(loan?.name ?? '');
  const [lender, setLender] = useState(loan?.lender ?? '');
  const [owner, setOwner] = useState<OwnerScope>(
    loan?.owner ?? (scope === 'pj' ? 'pj' : 'pessoal'),
  );
  const [principalText, setPrincipalText] = useState(
    loan ? formatInputBRL(loan.principalCents) : '',
  );
  const [monthlyText, setMonthlyText] = useState(
    loan ? formatInputBRL(loan.monthlyCents) : '',
  );
  const [months, setMonths] = useState(loan?.months ?? 12);
  const [totalText, setTotalText] = useState(loan ? formatInputBRL(loan.totalCents) : '');
  const [totalTouched, setTotalTouched] = useState(Boolean(loan));
  const [paidMonths, setPaidMonths] = useState(loan?.paidMonths ?? 0);
  const [firstDueDate, setFirstDueDate] = useState(loan?.firstDueDate ?? todayIso());
  const [notes, setNotes] = useState(loan?.notes ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (totalTouched) return;
    const mCents = Math.abs(parseMoneyToCents(monthlyText));
    if (mCents > 0 && months > 0) {
      setTotalText(formatInputBRL(mCents * months));
    }
  }, [monthlyText, months, totalTouched]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !lender.trim()) {
      fail('Informe o nome do empréstimo e a instituição / credor.');
      return;
    }
    const monthlyCents = Math.abs(parseMoneyToCents(monthlyText));
    const totalCents =
      Math.abs(parseMoneyToCents(totalText)) || monthlyCents * Math.max(1, months);
    const principalCents =
      Math.abs(parseMoneyToCents(principalText)) || totalCents;

    if (monthlyCents <= 0 || months <= 0) {
      fail('Informe o valor da parcela e a quantidade de meses.');
      return;
    }

    const payload = {
      name: name.trim(),
      lender: lender.trim(),
      owner: data.profile.enableBusiness ? owner : ('pessoal' as OwnerScope),
      principalCents,
      totalCents,
      monthlyCents,
      months: Math.max(1, Math.trunc(months)),
      paidMonths: Math.max(0, Math.min(Math.trunc(months), Math.trunc(paidMonths))),
      firstDueDate,
      notes: notes.trim() || null,
    };

    setSaving(true);
    try {
      if (loan) {
        await window.friendoApi.loans.update(loan.id, payload);
        notify(`Empréstimo "${payload.name}" atualizado.`);
      } else {
        await window.friendoApi.loans.create(payload);
        notify(`Empréstimo "${payload.name}" cadastrado.`);
      }
      await reload();
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao salvar empréstimo.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!loan) return;
    setSaving(true);
    try {
      await window.friendoApi.loans.remove(loan.id);
      await reload();
      notify(`Empréstimo "${loan.name}" excluído.`);
      onClose();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao excluir empréstimo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={loan ? 'Editar empréstimo' : 'Novo empréstimo'} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="form-grid">
          <label>
            Nome / Finalidade
            <input
              type="text"
              placeholder="Ex.: Financiamento de equipamento"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>

          <label>
            Instituição / Credor
            <input
              type="text"
              placeholder="Ex.: Banco ou financeira"
              value={lender}
              onChange={(e) => setLender(e.target.value)}
              required
            />
          </label>
        </div>

        {data.profile.enableBusiness && (
          <div style={{ marginBottom: 12 }}>
            <Segmented
              label="Perfil do empréstimo"
              value={owner}
              onChange={setOwner}
              options={[
                { id: 'pessoal', label: 'Pessoal (PF)' },
                { id: 'pj', label: 'Empresarial (PJ)' },
              ]}
            />
          </div>
        )}

        <div className="form-grid-3">
          <label>
            Parcela mensal (R$)
            <input
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 350,00"
              value={monthlyText}
              onChange={(e) => setMonthlyText(e.target.value)}
              required
            />
          </label>

          <label>
            Total de parcelas
            <input
              type="number"
              min={1}
              max={360}
              value={months}
              onChange={(e) => setMonths(Number(e.target.value))}
              required
            />
          </label>

          <label>
            Parcelas já pagas
            <input
              type="number"
              min={0}
              max={months}
              value={paidMonths}
              onChange={(e) => setPaidMonths(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="form-grid-3">
          <label>
            Valor contratado (R$)
            <input
              type="text"
              inputMode="decimal"
              placeholder="Opcional"
              value={principalText}
              onChange={(e) => setPrincipalText(e.target.value)}
            />
          </label>

          <label>
            Total com juros (R$)
            <input
              type="text"
              inputMode="decimal"
              value={totalText}
              onChange={(e) => {
                setTotalTouched(true);
                setTotalText(e.target.value);
              }}
              required
            />
          </label>

          <label>
            1º vencimento
            <input
              type="date"
              value={firstDueDate}
              onChange={(e) => setFirstDueDate(e.target.value)}
              required
            />
          </label>
        </div>

        <label>
          Observações (opcional)
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        <div className="actions" style={{ marginTop: 14 }}>
          {loan && (
            <ConfirmButton
              label="Excluir"
              confirmLabel="Confirmar exclusão"
              disabled={saving}
              onConfirm={handleDelete}
            />
          )}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={saving}>
            <Icon name="check" size={16} />
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

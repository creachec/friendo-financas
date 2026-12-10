import React, { useMemo } from 'react';
import {
  compactMoney,
  dayMonth,
  money,
  monthName,
  monthShort,
  plural,
  prettyName,
  signedMoney,
} from '@shared/format';
import type { AccountKind, AccountView, BillView, CreditCardSummary, TxView } from '@shared/types';
import { useApp } from '../context';
import { BankLogo } from './BankLogo';
import { Legend, LineChart, RankList } from './Charts';
import { Card, Empty, Icon, Meter, Row, Stat, Tag } from './Primitives';

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  conta_corrente: 'Conta corrente',
  poupanca: 'Poupança',
  carteira_digital: 'Carteira digital',
  dinheiro: 'Dinheiro / Caixa',
  beneficios: 'Benefícios',
  cartao_credito: 'Cartão de crédito',
};

function TxListRow({
  tx,
  showOwnerTag = false,
  onSelect,
}: {
  tx: TxView;
  showOwnerTag?: boolean;
  onSelect: (tx: TxView) => void;
}) {
  const isNeutral =
    tx.type === 'transferencia_interna' || tx.type === 'pagamento_fatura';
  const tone = isNeutral ? 'neutral' : tx.amountCents > 0 ? 'good' : undefined;

  return (
    <Row
      lead={<BankLogo slug={tx.account.institutionSlug} size="sm" />}
      title={
        <>
          {prettyName(tx.merchant || tx.description)}
          {showOwnerTag && (
            <Tag tone={tx.account.owner === 'pj' ? 'pj' : 'pf'}>
              {tx.account.owner === 'pj' ? 'PJ' : 'PF'}
            </Tag>
          )}
          {tx.installmentNumber && tx.installmentTotal && (
            <Tag tone="info">
              Parcela {tx.installmentNumber}/{tx.installmentTotal}
            </Tag>
          )}
          {tx.type === 'retirada_prolabore' && <Tag tone="good">Pró-labore</Tag>}
          {tx.status === 'a_revisar' && <Tag tone="warning">A revisar</Tag>}
        </>
      }
      note={
        <>
          {dayMonth(tx.date)} · {tx.account.name}
          {tx.category ? ` · ${tx.category.name}` : ''}
        </>
      }
      value={signedMoney(tx.amountCents)}
      tone={tone}
      onClick={() => onSelect(tx)}
    />
  );
}

function CardSummaryRow({
  card,
  onOpenCards,
}: {
  card: CreditCardSummary;
  onOpenCards: () => void;
}) {
  const tone = card.usagePct >= 80 ? 'over' : card.usagePct >= 60 ? 'warn' : 'good';
  return (
    <div style={{ padding: '10px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 6 }}>
        <button
          type="button"
          className="link plain"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
          onClick={onOpenCards}
        >
          <BankLogo slug={card.institutionSlug} size="sm" />
          <span>
            {card.name}
            {card.lastFour ? ` ••${card.lastFour}` : ''}
          </span>
        </button>
        <div style={{ textAlign: 'right' }}>
          <strong className="money">{money(card.currentInvoice.remainingCents)}</strong>
          <div>
            <small>Vence {dayMonth(card.currentInvoice.dueDate)}</small>
          </div>
        </div>
      </div>
      <Meter
        value={card.limitUsedCents}
        max={card.limitTotalCents}
        tone={tone}
        label={`${card.name}: ${Math.round(card.usagePct)}% do limite usado`}
      />
      <div className="cc-limit-row" style={{ marginTop: 5, marginBottom: 0 }}>
        <span>Usado: <b className="money">{money(card.limitUsedCents)}</b></span>
        <span>Disponível: <b className="money">{money(card.limitAvailableCents)}</b></span>
      </div>
    </div>
  );
}

function AccountRowItem({
  account,
  onSelect,
}: {
  account: AccountView;
  onSelect: (acc: AccountView) => void;
}) {
  return (
    <Row
      lead={<BankLogo slug={account.institutionSlug} size="sm" />}
      title={
        <>
          {account.name}
          {account.kind === 'beneficios' && <Tag tone="info">Benefícios</Tag>}
        </>
      }
      note={ACCOUNT_KIND_LABELS[account.kind]}
      value={money(account.balanceCents)}
      tone={account.balanceCents < 0 ? 'bad' : undefined}
      onClick={() => onSelect(account)}
    />
  );
}

function PendingBillsList({
  bills,
  onEdit,
}: {
  bills: BillView[];
  onEdit: (bill: BillView) => void;
}) {
  if (!bills.length) {
    return (
      <Empty title="Nenhuma conta fixa pendente">
        Quando cadastrar contas recorrentes, os próximos vencimentos aparecerão aqui.
      </Empty>
    );
  }
  return (
    <div className="rows">
      {bills.slice(0, 5).map((bill) => (
        <Row
          key={bill.id}
          title={
            <>
              {bill.name}
              {bill.status === 'atrasado' && <Tag tone="danger">Atrasada</Tag>}
            </>
          }
          note={
            <>
              {bill.dueDate
                ? `Vence em ${dayMonth(bill.dueDate)}`
                : bill.dueDay
                  ? `Todo dia ${bill.dueDay}`
                  : 'Sem dia fixo'}
              {bill.account ? ` · ${bill.account.name}` : ''}
            </>
          }
          value={bill.amountCents !== null ? money(bill.amountCents) : 'Variável'}
          onClick={() => onEdit(bill)}
        />
      ))}
    </div>
  );
}

export function HomePage() {
  const { data, scope, setScope, month, go, showTransactions, openDialog, reload, fail } =
    useApp();

  const {
    profile,
    summary,
    businessOverview,
    balanceSeries,
    spendingPace,
    categoriesComparison,
    monthPlan,
    bills,
    budgets,
    transactions,
    insights,
    mismatches,
  } = data;

  const bankAccounts = useMemo(
    () => summary.accounts.filter((a) => !a.archived && a.kind !== 'cartao_credito'),
    [summary.accounts],
  );
  const personalBankAccounts = useMemo(
    () => bankAccounts.filter((a) => a.owner === 'pessoal'),
    [bankAccounts],
  );
  const businessBankAccounts = useMemo(
    () => bankAccounts.filter((a) => a.owner === 'pj'),
    [bankAccounts],
  );
  const personalCards = useMemo(
    () => summary.creditCards.filter((c) => c.owner === 'pessoal'),
    [summary.creditCards],
  );
  const businessCards = useMemo(
    () => summary.creditCards.filter((c) => c.owner === 'pj'),
    [summary.creditCards],
  );

  const activeInsights = useMemo(
    () => insights.filter((i) => i.status === 'novo'),
    [insights],
  );

  const overdueBills = useMemo(
    () => bills.pending.filter((b) => b.status === 'atrasado'),
    [bills.pending],
  );
  const overBudgets = useMemo(
    () => budgets.items.filter((b) => b.alert === 'estourado'),
    [budgets.items],
  );
  const highUsageCards = useMemo(
    () => summary.creditCards.filter((c) => c.usagePct >= 80),
    [summary.creditCards],
  );

  async function handleDismissInsight(id: number) {
    try {
      await window.friendoApi.insights.dismiss(id, 'ignorado');
      await reload(true);
    } catch {
      fail('Não foi possível dispensar a sugestão.');
    }
  }

  // =========================================================================
  // VISÃO GERAL (PF + PJ LADO A LADO, SEM MISTURAR SALDOS)
  // =========================================================================
  if (scope === 'all') {
    const pfCashAccountsCount = personalBankAccounts.filter((a) => a.kind !== 'beneficios').length;
    const pjCashAccountsCount = businessBankAccounts.filter((a) => a.kind !== 'beneficios').length;

    return (
      <>
        <section className="dual-hero" aria-label="Caixas separados: Pessoal e Empresarial">
          <div className="dual-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <Tag tone="pf">Pessoal</Tag>
              <button type="button" className="link" onClick={() => setScope('pessoal')}>
                Abrir Pessoal <Icon name="arrow" size={14} />
              </button>
            </div>
            <div className="muted" style={{ marginTop: 10 }}>Caixa Pessoal</div>
            <div className="big-val money">{money(summary.personalCashCents)}</div>
            <div className="muted">
              {plural(pfCashAccountsCount, 'conta bancária', 'contas bancárias')}
              {summary.hasBenefitsAccount && (
                <> · + <strong className="money">{money(summary.benefitsBalanceCents)}</strong> em benefícios</>
              )}
            </div>
          </div>

          <div className="dual-box pj-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <Tag tone="pj">Empresarial</Tag>
              <button
                type="button"
                className="link"
                style={{ color: '#f18496' }}
                onClick={() => setScope('pj')}
              >
                Abrir Empresa <Icon name="arrow" size={14} />
              </button>
            </div>
            <div className="muted" style={{ marginTop: 10 }}>
              Caixa Empresarial{profile.companyName ? ` · ${profile.companyName}` : ''}
            </div>
            <div className="big-val money">{money(summary.businessCashCents)}</div>
            <div className="muted">
              {plural(pjCashAccountsCount, 'conta PJ', 'contas PJ')}
            </div>
          </div>
        </section>

        <div className="stat-row">
          <Stat
            label="Retiradas / Pró-labore no mês"
            value={money(businessOverview.withdrawalsMonthCents)}
            note={`Transferências da empresa para o pessoal em ${monthName(month)}`}
          />
          <Stat
            label="Faturas abertas (PF + PJ)"
            value={money(summary.openInvoicesTotalCents)}
            note={
              summary.creditCards.length > 0
                ? `Limite livre total: ${money(summary.creditLimitAvailableCents)}`
                : 'Nenhum cartão cadastrado'
            }
          />
          <Stat
            label="Saldo líquido do mês"
            value={signedMoney(summary.monthNetCents)}
            tone={summary.monthNetCents >= 0 ? 'good' : 'bad'}
            note={`Entradas ${money(summary.monthIncomeCents)} · Saídas ${money(summary.monthExpenseCents)}`}
          />
          <Stat
            label="A revisar"
            value={String(summary.reviewCount)}
            tone={summary.reviewCount > 0 ? 'warn' : 'good'}
            note={summary.reviewCount > 0 ? 'Clique em Lançamentos para conferir' : 'Tudo conferido'}
            icon="alert"
          />
        </div>

        <div className="grid-2">
          <Card
            title="Contas Pessoais"
            icon="wallet"
            aside={
              <button
                type="button"
                className="link"
                onClick={() => {
                  setScope('pessoal');
                  go('contas', 'saldos');
                }}
              >
                Gerenciar <Icon name="arrow" size={14} />
              </button>
            }
          >
            {personalBankAccounts.length === 0 && personalCards.length === 0 ? (
              <Empty title="Sem contas pessoais">Adicione suas contas PF na aba Contas.</Empty>
            ) : (
              <div className="rows">
                {personalBankAccounts.map((acc) => (
                  <AccountRowItem
                    key={acc.id}
                    account={acc}
                    onSelect={(a) => showTransactions({ account: a.slug })}
                  />
                ))}
                {personalCards.map((card) => (
                  <Row
                    key={card.accountId}
                    lead={<BankLogo slug={card.institutionSlug} size="sm" />}
                    title={
                      <>
                        {card.name} <Tag tone="pf">Cartão</Tag>
                      </>
                    }
                    note={`Fatura atual · Limite livre ${money(card.limitAvailableCents)}`}
                    value={money(card.currentInvoice.remainingCents)}
                    onClick={() => go('contas', 'cartoes')}
                  />
                ))}
              </div>
            )}
          </Card>

          <Card
            title="Contas Empresariais"
            icon="building-2"
            aside={
              <button
                type="button"
                className="link"
                onClick={() => {
                  setScope('pj');
                  go('contas', 'saldos');
                }}
              >
                Gerenciar <Icon name="arrow" size={14} />
              </button>
            }
          >
            {businessBankAccounts.length === 0 && businessCards.length === 0 ? (
              <Empty title="Sem contas empresariais">Adicione contas ou caixa físico PJ na aba Contas.</Empty>
            ) : (
              <div className="rows">
                {businessBankAccounts.map((acc) => (
                  <AccountRowItem
                    key={acc.id}
                    account={acc}
                    onSelect={(a) => showTransactions({ account: a.slug })}
                  />
                ))}
                {businessCards.map((card) => (
                  <Row
                    key={card.accountId}
                    lead={<BankLogo slug={card.institutionSlug} size="sm" />}
                    title={
                      <>
                        {card.name} <Tag tone="pj">Cartão PJ</Tag>
                      </>
                    }
                    note={`Fatura atual · Limite livre ${money(card.limitAvailableCents)}`}
                    value={money(card.currentInvoice.remainingCents)}
                    onClick={() => go('contas', 'cartoes')}
                  />
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card
          title="Últimos lançamentos (PF e PJ)"
          icon="list"
          aside={
            <button type="button" className="link" onClick={() => go('lancamentos', 'todos')}>
              Ver todos <Icon name="arrow" size={14} />
            </button>
          }
        >
          {transactions.items.length === 0 ? (
            <Empty title="Nenhum lançamento neste mês">
              Use “Lançar movimentação” ou importe um extrato para começar.
            </Empty>
          ) : (
            <div className="rows">
              {transactions.items.slice(0, 10).map((tx) => (
                <TxListRow
                  key={tx.id}
                  tx={tx}
                  showOwnerTag
                  onSelect={(item) => openDialog({ kind: 'tx', tx: item })}
                />
              ))}
            </div>
          )}
        </Card>
      </>
    );
  }

  // =========================================================================
  // VISÃO EMPRESARIAL (PJ)
  // =========================================================================
  if (scope === 'pj') {
    return (
      <>
        <section className="hero" aria-label="Resumo do caixa empresarial">
          <div className="hero-copy">
            <div className="hero-label">
              <Icon name="building-2" size={18} />
              <span>
                Caixa Empresarial{profile.companyName ? ` · ${profile.companyName}` : ''}
              </span>
            </div>
            <div className="hero-value money">{money(summary.businessCashCents)}</div>
            <div className="hero-note">
              <span>
                Caixa retido em {monthName(month)}:{' '}
                <strong className={`money ${businessOverview.retainedCashMonthCents >= 0 ? 'good' : 'bad'}`}>
                  {signedMoney(businessOverview.retainedCashMonthCents)}
                </strong>
              </span>
              <span>{plural(businessBankAccounts.length, 'conta PJ', 'contas PJ')}</span>
            </div>
          </div>

          <LineChart
            height={118}
            axis={false}
            label="Evolução do caixa empresarial"
            format={money}
            series={[{ name: 'Caixa PJ', className: 's-main' }]}
            points={balanceSeries.map((p) => ({ label: dayMonth(p.date), values: [p.cents] }))}
          />

          <div className="hero-stats">
            <Stat
              label="Faturamento no mês"
              value={money(businessOverview.revenueMonthCents)}
              tone="good"
              note={monthName(month)}
            />
            <Stat
              label="Despesas da empresa"
              value={money(businessOverview.expensesMonthCents)}
              note={`Lucro operacional: ${money(businessOverview.operatingProfitCents)}`}
            />
            <Stat
              label="Retiradas / Pró-labore"
              value={money(businessOverview.withdrawalsMonthCents)}
              note={`Caixa retido: ${signedMoney(businessOverview.retainedCashMonthCents)}`}
              icon="arrow-left-right"
            />
          </div>
        </section>

        <div className="home-grid">
          <Card
            className="area-6"
            title="Resultado da empresa no mês"
            icon="bars"
            aside={
              <button
                type="button"
                className="link"
                onClick={() => go('relatorios')}
              >
                Ver DRE <Icon name="arrow" size={14} />
              </button>
            }
          >
            <dl className="ledger">
              <div>
                <dt>Faturamento (receitas)</dt>
                <dd className="money good">+{money(businessOverview.revenueMonthCents)}</dd>
              </div>
              <div>
                <dt>Despesas operacionais</dt>
                <dd className="money">−{money(businessOverview.expensesMonthCents)}</dd>
              </div>
              <div>
                <dt><strong>Lucro operacional</strong></dt>
                <dd className={`money ${businessOverview.operatingProfitCents >= 0 ? 'good' : 'bad'}`}>
                  <strong>{money(businessOverview.operatingProfitCents)}</strong>
                </dd>
              </div>
              <div>
                <dt>Retiradas / Pró-labore</dt>
                <dd className="money">−{money(businessOverview.withdrawalsMonthCents)}</dd>
              </div>
              <div className="total">
                <dt>Caixa retido no mês</dt>
                <dd className={`money ${businessOverview.retainedCashMonthCents >= 0 ? 'good' : 'bad'}`}>
                  {money(businessOverview.retainedCashMonthCents)}
                </dd>
              </div>
            </dl>

            <div style={{ marginTop: 16 }}>
              <button
                type="button"
                className="primary wide"
                onClick={() =>
                  openDialog({ kind: 'manual', defaultType: 'retirada_prolabore' })
                }
              >
                <Icon name="arrow-left-right" size={16} />
                Registrar Retirada / Pró-labore
              </button>
            </div>
          </Card>

          <Card
            className="area-6"
            title="Contas e cartões PJ"
            icon="wallet"
            aside={
              <button type="button" className="link" onClick={() => go('contas', 'saldos')}>
                Gerenciar <Icon name="arrow" size={14} />
              </button>
            }
          >
            {businessBankAccounts.length === 0 && businessCards.length === 0 ? (
              <Empty title="Nenhuma conta PJ cadastrada">
                <button
                  type="button"
                  className="ghost small"
                  style={{ marginTop: 10 }}
                  onClick={() => openDialog({ kind: 'account', account: null })}
                >
                  Adicionar conta PJ
                </button>
              </Empty>
            ) : (
              <div className="rows">
                {businessBankAccounts.map((acc) => (
                  <AccountRowItem
                    key={acc.id}
                    account={acc}
                    onSelect={(a) => showTransactions({ account: a.slug })}
                  />
                ))}
                {businessCards.map((card) => (
                  <CardSummaryRow
                    key={card.accountId}
                    card={card}
                    onOpenCards={() => go('contas', 'cartoes')}
                  />
                ))}
              </div>
            )}
          </Card>

          <Card
            className="area-6"
            title="Próximas saídas PJ"
            icon="receipt"
            aside={
              <button type="button" className="link" onClick={() => go('planejar', 'fixas')}>
                Contas fixas <Icon name="arrow" size={14} />
              </button>
            }
          >
            <PendingBillsList
              bills={bills.pending}
              onEdit={(bill) => openDialog({ kind: 'bill', bill })}
            />
          </Card>

          <Card
            className="area-6"
            title="Últimos lançamentos PJ"
            icon="list"
            aside={
              <button type="button" className="link" onClick={() => go('lancamentos', 'todos')}>
                Ver todos <Icon name="arrow" size={14} />
              </button>
            }
          >
            {transactions.items.length === 0 ? (
              <Empty title="Sem lançamentos PJ neste mês">
                Importe um extrato PJ ou clique em “Lançar movimentação”.
              </Empty>
            ) : (
              <div className="rows">
                {transactions.items.slice(0, 8).map((tx) => (
                  <TxListRow
                    key={tx.id}
                    tx={tx}
                    onSelect={(item) => openDialog({ kind: 'tx', tx: item })}
                  />
                ))}
              </div>
            )}
          </Card>
        </div>
      </>
    );
  }

  // =========================================================================
  // VISÃO PESSOAL (PF — PADRÃO)
  // =========================================================================
  const pfNonBenefitAccountsCount = personalBankAccounts.filter(
    (a) => a.kind !== 'beneficios',
  ).length;
  const proj = monthPlan.projection;
  const needsAttentionCount =
    (summary.reviewCount > 0 ? 1 : 0) +
    (overdueBills.length > 0 ? 1 : 0) +
    (overBudgets.length > 0 ? 1 : 0) +
    (highUsageCards.length > 0 ? 1 : 0) +
    (mismatches.length > 0 ? 1 : 0);

  const pacePoints = spendingPace.points.map((pt) => ({
    label: `Dia ${pt.day}`,
    values: [pt.currentCents, pt.previousCents],
  }));

  const topCategories = categoriesComparison.items
    .filter((c) => c.spentCents > 0)
    .slice(0, 4);

  return (
    <>
      <section className="hero" aria-label="Resumo financeiro pessoal">
        <div className="hero-copy">
          <div className="hero-label">
            <Icon name="wallet" size={18} />
            <span>Saldo em contas pessoais</span>
          </div>
          <div className="hero-value money">{money(summary.personalCashCents)}</div>
          <div className="hero-note">
            <span>
              Variação em {monthName(month)}:{' '}
              <strong className={`money ${summary.monthNetCents >= 0 ? 'good' : 'bad'}`}>
                {signedMoney(summary.monthNetCents)}
              </strong>
            </span>
            <span>{plural(pfNonBenefitAccountsCount, 'conta ativa', 'contas ativas')}</span>
          </div>
        </div>

        <LineChart
          height={118}
          axis={false}
          label="Evolução do saldo em contas pessoais"
          format={money}
          series={[{ name: 'Saldo', className: 's-main' }]}
          points={balanceSeries.map((p) => ({ label: dayMonth(p.date), values: [p.cents] }))}
        />

        <div className="hero-stats">
          <Stat
            label="Faturas abertas"
            value={money(summary.openInvoicesTotalCents)}
            note={
              summary.creditCards.length > 0
                ? `Limite livre: ${money(summary.creditLimitAvailableCents)}`
                : 'Nenhum cartão cadastrado'
            }
          />
          <Stat
            label="Gastos do mês"
            value={money(summary.monthExpenseCents)}
            note={
              spendingPace.previousAtSameDayCents > 0
                ? `vs ${money(spendingPace.previousAtSameDayCents)} até o dia ${spendingPace.today} de ${monthShort(spendingPace.previousMonth)}`
                : monthName(month)
            }
          />
          {summary.hasBenefitsAccount ? (
            <Stat
              label="Benefícios"
              value={money(summary.benefitsBalanceCents)}
              note="Saldo restrito (vale / alimentação)"
            />
          ) : (
            <Stat
              label="Entradas do mês"
              value={money(summary.monthIncomeCents)}
              tone="good"
              note={monthName(month)}
            />
          )}
        </div>
      </section>

      <div className="simulation-entry">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="row-icon">
            <Icon name="shopping-cart" size={18} />
          </span>
          <div>
            <strong>Posso comprar?</strong>
            <div className="muted">
              Simule uma compra à vista no saldo ou parcelada no cartão antes de fechar negócio.
            </div>
          </div>
        </div>
        <button type="button" className="ghost" onClick={() => go('planejar', 'simular')}>
          Simular compra
          <Icon name="arrow" size={16} />
        </button>
      </div>

      <div className="home-grid">
        <Card
          className="area-7"
          title="Projeção até o fim do mês"
          icon="trending-up"
          aside={
            <button type="button" className="link" onClick={() => go('planejar', 'mes')}>
              Ver plano completo <Icon name="arrow" size={14} />
            </button>
          }
        >
          {proj ? (
            <dl className="ledger">
              <div>
                <dt>Saldo hoje</dt>
                <dd className="money">{money(proj.balanceCents)}</dd>
              </div>
              {proj.expectedIncomeCents > 0 && (
                <div>
                  <dt>Entradas ainda previstas</dt>
                  <dd className="money good">+{money(proj.expectedIncomeCents)}</dd>
                </div>
              )}
              <div>
                <dt>Contas fixas pendentes</dt>
                <dd className="money">−{money(proj.pendingBillsCents)}</dd>
              </div>
              <div>
                <dt>Faturas de cartão a vencer</dt>
                <dd className="money">−{money(proj.pendingInvoicesCents)}</dd>
              </div>
              {proj.pendingLoansCents > 0 && (
                <div>
                  <dt>Parcelas de empréstimos</dt>
                  <dd className="money">−{money(proj.pendingLoansCents)}</dd>
                </div>
              )}
              <div>
                <dt>Orçamento que resta</dt>
                <dd className="money">−{money(proj.budgetLeftCents)}</dd>
              </div>
              <div className="total">
                <dt>Sobra prevista em {dayMonth(proj.endDate)}</dt>
                <dd className={`money ${proj.endCents >= 0 ? 'good' : 'bad'}`}>
                  {money(proj.endCents)}
                </dd>
              </div>
            </dl>
          ) : (
            <dl className="ledger">
              <div>
                <dt>Entradas em {monthName(month)}</dt>
                <dd className="money good">+{money(summary.monthIncomeCents)}</dd>
              </div>
              <div>
                <dt>Gastos em {monthName(month)}</dt>
                <dd className="money">−{money(summary.monthExpenseCents)}</dd>
              </div>
              <div className="total">
                <dt>Resultado do mês</dt>
                <dd className={`money ${summary.monthNetCents >= 0 ? 'good' : 'bad'}`}>
                  {signedMoney(summary.monthNetCents)}
                </dd>
              </div>
            </dl>
          )}
        </Card>

        <Card className="area-5" title="Precisa de você" icon="alert">
          {needsAttentionCount === 0 ? (
            <Empty title="Tudo em dia">
              Nenhuma revisão pendente, conta atrasada ou limite crítico neste mês.
            </Empty>
          ) : (
            <div className="rows">
              {summary.reviewCount > 0 && (
                <Row
                  title={plural(summary.reviewCount, 'lançamento para revisar', 'lançamentos para revisar')}
                  note="Confirme categoria ou tipo para manter o controle limpo"
                  value={<Tag tone="warning">{summary.reviewCount}</Tag>}
                  onClick={() => go('lancamentos', 'revisar')}
                />
              )}
              {overdueBills.length > 0 && (
                <Row
                  title={plural(overdueBills.length, 'conta fixa atrasada', 'contas fixas atrasadas')}
                  note={overdueBills.map((b) => b.name).slice(0, 2).join(', ')}
                  value={<Tag tone="danger">Atrasada</Tag>}
                  onClick={() => go('planejar', 'fixas')}
                />
              )}
              {overBudgets.length > 0 && (
                <Row
                  title={plural(overBudgets.length, 'categoria acima do orçamento', 'categorias acima do orçamento')}
                  note={overBudgets.map((b) => b.category.name).slice(0, 2).join(', ')}
                  value={<Tag tone="danger">Estourado</Tag>}
                  onClick={() => go('planejar', 'orcamento')}
                />
              )}
              {highUsageCards.map((card) => (
                <Row
                  key={card.accountId}
                  title={`${card.name} em ${Math.round(card.usagePct)}% do limite`}
                  note={`Disponível: ${money(card.limitAvailableCents)}`}
                  value={<Tag tone="warning">&gt;80%</Tag>}
                  onClick={() => go('contas', 'cartoes')}
                />
              ))}
              {mismatches.length > 0 && (
                <Row
                  title={plural(mismatches.length, 'diferença na conferência de saldo', 'diferenças na conferência de saldo')}
                  note="Verifique o saldo do extrato na aba Conferência"
                  value={<Tag tone="warning">Conferir</Tag>}
                  onClick={() => go('contas', 'conferencia')}
                />
              )}
            </div>
          )}
        </Card>

        <Card
          className="area-7"
          title="Ritmo de gastos do mês"
          icon="bars"
          aside={
            <button type="button" className="link" onClick={() => go('relatorios')}>
              Relatórios <Icon name="arrow" size={14} />
            </button>
          }
        >
          <div className="lead">
            <b className="money">{money(spendingPace.spentCents)}</b>
            <span className="muted">
              {spendingPace.previousAtSameDayCents > 0
                ? `até o dia ${spendingPace.today} (era ${money(spendingPace.previousAtSameDayCents)} em ${monthShort(spendingPace.previousMonth)})`
                : `gasto acumulado em ${monthName(month)}`}
            </span>
          </div>

          <LineChart
            height={172}
            axis
            label="Ritmo de gastos acumulado comparado ao mês anterior"
            format={money}
            tickFormat={compactMoney}
            series={[
              { name: monthName(month), className: 's-main' },
              { name: monthName(spendingPace.previousMonth), className: 's-prev' },
            ]}
            points={pacePoints}
            xLabels={(idx) => {
              const day = spendingPace.points[idx]?.day;
              if (!day) return null;
              if (day === 1 || day === 10 || day === 20 || day === spendingPace.lastDay) {
                return String(day);
              }
              return null;
            }}
          />

          <Legend
            items={[
              { name: monthName(month), className: 's-main' },
              { name: monthName(spendingPace.previousMonth), className: 's-prev' },
            ]}
          />

          {topCategories.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <h3 style={{ marginBottom: 4 }}>Maiores categorias</h3>
              <RankList
                items={topCategories.map((cat) => ({
                  key: cat.slug,
                  label: cat.name,
                  category: cat.slug,
                  value: cat.spentCents,
                  display: money(cat.spentCents),
                  note:
                    cat.previousCents > 0
                      ? `Mês anterior: ${money(cat.previousCents)}`
                      : plural(cat.count, 'lançamento', 'lançamentos'),
                  onClick: () => showTransactions({ category: cat.slug }),
                }))}
              />
            </div>
          )}
        </Card>

        <Card
          className="area-5"
          title="Cartões de crédito"
          icon="credit-card"
          aside={
            <button type="button" className="link" onClick={() => go('contas', 'cartoes')}>
              Ver faturas <Icon name="arrow" size={14} />
            </button>
          }
        >
          {summary.creditCards.length === 0 ? (
            <Empty title="Nenhum cartão cadastrado">
              Cadastre seus cartões para acompanhar limite disponível, faturas e parcelas.
              <div style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="ghost small"
                  onClick={() =>
                    openDialog({ kind: 'account', account: null, forceCreditCard: true })
                  }
                >
                  <Icon name="plus" size={14} />
                  Adicionar cartão
                </button>
              </div>
            </Empty>
          ) : (
            <div className="rows">
              {summary.creditCards.slice(0, 4).map((card) => (
                <CardSummaryRow
                  key={card.accountId}
                  card={card}
                  onOpenCards={() => go('contas', 'cartoes')}
                />
              ))}
            </div>
          )}
        </Card>

        <Card
          className="area-6"
          title="Próximas saídas"
          icon="receipt"
          aside={
            <button type="button" className="link" onClick={() => go('planejar', 'fixas')}>
              Contas fixas <Icon name="arrow" size={14} />
            </button>
          }
        >
          <PendingBillsList
            bills={bills.pending}
            onEdit={(bill) => openDialog({ kind: 'bill', bill })}
          />
        </Card>

        <Card
          className="area-6"
          title="Contas pessoais"
          icon="wallet"
          aside={
            <button type="button" className="link" onClick={() => go('contas', 'saldos')}>
              Ver todas <Icon name="arrow" size={14} />
            </button>
          }
        >
          {personalBankAccounts.length === 0 ? (
            <Empty title="Nenhuma conta cadastrada">
              <button
                type="button"
                className="ghost small"
                style={{ marginTop: 10 }}
                onClick={() => openDialog({ kind: 'account', account: null })}
              >
                <Icon name="plus" size={14} />
                Adicionar conta
              </button>
            </Empty>
          ) : (
            <div className="rows">
              {personalBankAccounts.map((acc) => (
                <AccountRowItem
                  key={acc.id}
                  account={acc}
                  onSelect={(a) => showTransactions({ account: a.slug })}
                />
              ))}
            </div>
          )}
        </Card>

        {activeInsights.length > 0 && (
          <Card className="area-12" title="Sugestões locais" icon="info">
            <div className="rows">
              {activeInsights.slice(0, 4).map((item) => (
                <Row
                  key={item.id}
                  title={
                    <>
                      {item.title}
                      <Tag
                        tone={
                          item.tone === 'warning'
                            ? 'warning'
                            : item.tone === 'good'
                              ? 'good'
                              : 'info'
                        }
                      >
                        {item.tone === 'warning'
                          ? 'Atenção'
                          : item.tone === 'good'
                            ? 'Positivo'
                            : 'Dica'}
                      </Tag>
                    </>
                  }
                  note={item.text}
                >
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => void handleDismissInsight(item.id)}
                  >
                    Dispensar
                  </button>
                </Row>
              ))}
            </div>
          </Card>
        )}

        <Card
          className="area-12"
          title="Últimos lançamentos"
          icon="list"
          aside={
            <button type="button" className="link" onClick={() => go('lancamentos', 'todos')}>
              Ver todos <Icon name="arrow" size={14} />
            </button>
          }
        >
          {transactions.items.length === 0 ? (
            <Empty title="Nenhum lançamento neste mês">
              Clique em “Lançar movimentação” no menu à esquerda ou importe um extrato OFX/CSV.
            </Empty>
          ) : (
            <div className="rows">
              {transactions.items.slice(0, 8).map((tx) => (
                <TxListRow
                  key={tx.id}
                  tx={tx}
                  onSelect={(item) => openDialog({ kind: 'tx', tx: item })}
                />
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

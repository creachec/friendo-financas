import React, { useEffect, useMemo, useState } from 'react';
import type {
  BillView,
  GoalView,
  LoanView,
  OwnerScope,
  PurchaseSimulationResult,
} from '@shared/types';
import {
  compactMoney,
  currentMonthIso,
  dayMonth,
  fullDate,
  money,
  monthLabel,
  parseMoneyToCents,
  plural,
  todayIso,
} from '@shared/format';
import { useApp } from '../context';
import { BankLogo } from './BankLogo';
import { Legend, LineChart } from './Charts';
import {
  Card,
  CategoryIcon,
  ConfirmButton,
  Empty,
  Icon,
  Meter,
  Row,
  Segmented,
  Stat,
  Tag,
} from './Primitives';

const GOAL_KIND_LABELS: Record<GoalView['kind'], string> = {
  pessoal: 'Pessoal',
  reserva: 'Reserva',
  equipamento: 'Equipamento',
  viagem: 'Viagem',
  outro: 'Meta',
};

function cardRefLabel(name: string): string {
  const clean = name.trim();
  return /^cart[aã]o\b/i.test(clean) ? clean : `cartão ${clean}`;
}

function accountRefLabel(name: string): string {
  const clean = name.trim();
  return /^conta\b/i.test(clean) ? `sua ${clean}` : `sua conta ${clean}`;
}

export function PlanMonthTab() {
  const { data, go } = useApp();
  const mp = data.monthPlan;
  const proj = mp.projection;

  const totalOutPlanned =
    mp.billsPlannedCents +
    mp.cardInvoicesDueCents +
    mp.loansDueCents +
    mp.budgetsPlannedCents;
  const planSurplusCents = mp.incomePlannedCents - totalOutPlanned;

  const invoicesDoneCents = proj
    ? Math.max(0, mp.cardInvoicesDueCents - proj.pendingInvoicesCents)
    : 0;
  const invoicesLeftCents = proj ? proj.pendingInvoicesCents : mp.cardInvoicesDueCents;

  const loansDoneCents = proj
    ? Math.max(0, mp.loansDueCents - proj.pendingLoansCents)
    : 0;
  const loansLeftCents = proj ? proj.pendingLoansCents : mp.loansDueCents;

  const totalOutDone =
    mp.billsDoneCents +
    invoicesDoneCents +
    loansDoneCents +
    mp.budgetsSpentCents +
    mp.unplannedCents;
  const totalOutLeft =
    mp.billsLeftCents + invoicesLeftCents + loansLeftCents + mp.budgetsLeftCents;

  return (
    <div className="stack">
      <div className="stat-row">
        {proj && (
          <Stat
            label="Sobra prevista no fim do mês"
            value={money(proj.endCents)}
            tone={proj.endCents < 0 ? 'bad' : 'good'}
            note={`Previsão em ${fullDate(proj.endDate)}`}
          />
        )}
        <Stat
          label="Sobra do plano com orçamento"
          value={money(planSurplusCents)}
          tone={planSurplusCents < 0 ? 'bad' : 'good'}
          note="Entradas previstas menos compromissos e limites"
        />
        <Stat
          label="Entradas previstas"
          value={money(mp.incomePlannedCents)}
          note={`Recebido até agora: ${money(mp.incomeDoneCents)}`}
        />
        <Stat
          label="Faturas de cartão no mês"
          value={money(mp.cardInvoicesDueCents)}
          note={proj ? `Ainda a pagar: ${money(proj.pendingInvoicesCents)}` : 'Vencimentos do mês'}
        />
      </div>

      <div className="simulation-entry">
        <span>
          Pensando em fazer uma compra? Simule o impacto no saldo dos próximos 30 dias ou nas
          próximas faturas do cartão.
        </span>
        <button type="button" className="primary small" onClick={() => go('planejar', 'simular')}>
          <Icon name="shopping-cart" size={14} />
          Posso comprar?
        </button>
      </div>

      <Card title="Plano do mês" icon="calendar-days">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Bloco</th>
                <th>Previsto</th>
                <th>Realizado</th>
                <th>Falta</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Entradas</th>
                <td className="money good">{money(mp.incomePlannedCents)}</td>
                <td className="money good">{money(mp.incomeDoneCents)}</td>
                <td className="money">
                  {money(Math.max(0, mp.incomePlannedCents - mp.incomeDoneCents))}
                </td>
              </tr>
              <tr>
                <th>
                  <button
                    type="button"
                    className="link plain"
                    onClick={() => go('planejar', 'fixas')}
                  >
                    Contas fixas
                  </button>
                </th>
                <td className="money">{money(mp.billsPlannedCents)}</td>
                <td className="money">{money(mp.billsDoneCents)}</td>
                <td className="money">{money(mp.billsLeftCents)}</td>
              </tr>
              <tr>
                <th>
                  <button
                    type="button"
                    className="link plain"
                    onClick={() => go('contas', 'cartoes')}
                  >
                    Faturas de cartão a vencer
                  </button>
                </th>
                <td className="money">{money(mp.cardInvoicesDueCents)}</td>
                <td className="money">{money(invoicesDoneCents)}</td>
                <td className="money">{money(invoicesLeftCents)}</td>
              </tr>
              <tr>
                <th>
                  <button
                    type="button"
                    className="link plain"
                    onClick={() => go('planejar', 'emprestimos')}
                  >
                    Empréstimos e parcelas
                  </button>
                </th>
                <td className="money">{money(mp.loansDueCents)}</td>
                <td className="money">{money(loansDoneCents)}</td>
                <td className="money">{money(loansLeftCents)}</td>
              </tr>
              <tr>
                <th>
                  <button
                    type="button"
                    className="link plain"
                    onClick={() => go('planejar', 'orcamento')}
                  >
                    Orçamento por categoria
                  </button>
                </th>
                <td className="money">{money(mp.budgetsPlannedCents)}</td>
                <td className="money">{money(mp.budgetsSpentCents)}</td>
                <td className="money">{money(mp.budgetsLeftCents)}</td>
              </tr>
              <tr>
                <th>Fora do plano</th>
                <td className="muted">—</td>
                <td className="money">{money(mp.unplannedCents)}</td>
                <td className="muted">—</td>
              </tr>
              <tr className="total">
                <th>Total de saídas</th>
                <td className="money">{money(totalOutPlanned)}</td>
                <td className="money">{money(totalOutDone)}</td>
                <td className="money">{money(totalOutLeft)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {proj && (
        <Card title="Composição da sobra prevista" icon="trending-up">
          <dl className="ledger">
            <div>
              <dt>Saldo atual em contas</dt>
              <dd className="money">{money(proj.balanceCents)}</dd>
            </div>
            <div>
              <dt>+ Entradas ainda esperadas</dt>
              <dd className="money good">+{money(proj.expectedIncomeCents)}</dd>
            </div>
            <div>
              <dt>− Contas fixas pendentes</dt>
              <dd className="money">−{money(proj.pendingBillsCents)}</dd>
            </div>
            <div>
              <dt>− Faturas de cartão a pagar</dt>
              <dd className="money">−{money(proj.pendingInvoicesCents)}</dd>
            </div>
            <div>
              <dt>− Parcelas de empréstimos pendentes</dt>
              <dd className="money">−{money(proj.pendingLoansCents)}</dd>
            </div>
            <div>
              <dt>− Orçamento ainda disponível</dt>
              <dd className="money">−{money(proj.budgetLeftCents)}</dd>
            </div>
            <div className="total">
              <dt>Saldo previsto em {fullDate(proj.endDate)}</dt>
              <dd className={`money ${proj.endCents < 0 ? 'bad' : 'good'}`}>
                {money(proj.endCents)}
              </dd>
            </div>
          </dl>
        </Card>
      )}
    </div>
  );
}

export function PurchaseSimTab() {
  const { data, scope, openDialog, fail } = useApp();

  const [mode, setMode] = useState<'cash' | 'credit'>('cash');
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(todayIso());
  const [delayIncome, setDelayIncome] = useState(false);
  const [installmentsCount, setInstallmentsCount] = useState(3);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PurchaseSimulationResult | null>(null);

  const bankAccounts = useMemo(
    () =>
      data.summary.accounts.filter(
        (a) => !a.archived && a.kind !== 'cartao_credito' && a.kind !== 'beneficios',
      ),
    [data.summary.accounts],
  );

  const creditCards = data.summary.creditCards;

  const [cashAccountId, setCashAccountId] = useState<number>(() => bankAccounts[0]?.id ?? 0);
  const [cardAccountId, setCardAccountId] = useState<number>(
    () => creditCards[0]?.accountId ?? 0,
  );

  useEffect(() => {
    if (bankAccounts.length > 0 && !bankAccounts.some((a) => a.id === cashAccountId)) {
      setCashAccountId(bankAccounts[0].id);
    }
  }, [bankAccounts, cashAccountId]);

  useEffect(() => {
    if (creditCards.length > 0 && !creditCards.some((c) => c.accountId === cardAccountId)) {
      setCardAccountId(creditCards[0].accountId);
    }
  }, [creditCards, cardAccountId]);

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = Math.abs(parseMoneyToCents(amountText));
    if (amountCents <= 0) {
      fail('Informe um valor válido maior que zero.');
      return;
    }

    const accountId = mode === 'cash' ? cashAccountId : cardAccountId;
    if (!accountId) {
      fail(
        mode === 'cash'
          ? 'Cadastre ao menos uma conta bancária para simular à vista.'
          : 'Cadastre ao menos um cartão de crédito para simular parcelado.',
      );
      return;
    }

    const chosenAccount = data.summary.accounts.find((a) => a.id === accountId);
    const simScope: OwnerScope =
      chosenAccount?.owner ?? (scope === 'pj' ? 'pj' : 'pessoal');

    setRunning(true);
    try {
      const res = await window.friendoApi.simulation.run({
        scope: simScope,
        mode,
        amountCents,
        date,
        accountId,
        installmentsCount: mode === 'credit' ? installmentsCount : 1,
        delayIncomeDays: mode === 'cash' && delayIncome ? 7 : 0,
      });
      setResult(res);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao executar simulação.');
    } finally {
      setRunning(false);
    }
  }

  const missingCash = mode === 'cash' && bankAccounts.length === 0;
  const missingCard = mode === 'credit' && creditCards.length === 0;

  return (
    <div className="stack">
      <Card
        title="Posso comprar?"
        icon="shopping-cart"
        aside={
          <Segmented
            label="Forma de pagamento na simulação"
            value={mode}
            onChange={(next) => {
              setMode(next);
              setResult(null);
            }}
            options={[
              { id: 'cash', label: 'À vista (Débito / Pix)' },
              { id: 'credit', label: 'Parcelado no cartão' },
            ]}
          />
        }
      >
        {missingCash || missingCard ? (
          <div style={{ textAlign: 'center', padding: '12px 0' }}>
            <Empty
              title={
                missingCash
                  ? 'Nenhuma conta bancária disponível neste perfil'
                  : 'Nenhum cartão de crédito cadastrado neste perfil'
              }
            >
              {missingCash
                ? 'Adicione uma conta para simular compras à vista.'
                : 'Adicione um cartão de crédito para simular compras parceladas e impacto nas faturas.'}
            </Empty>
            <button
              type="button"
              className="primary"
              onClick={() =>
                openDialog({
                  kind: 'account',
                  account: null,
                  forceCreditCard: missingCard,
                })
              }
            >
              <Icon name="plus" size={16} />
              {missingCard ? 'Cadastrar cartão de crédito' : 'Cadastrar conta bancária'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSimulate}>
            <div className={mode === 'credit' ? 'form-grid-3' : 'form-grid'}>
              <label>
                Valor da compra (R$)
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Ex.: 450,00"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  required
                />
              </label>

              <label>
                Data prevista da compra
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </label>

              {mode === 'credit' && (
                <label>
                  Parcelamento
                  <select
                    value={installmentsCount}
                    onChange={(e) => setInstallmentsCount(Number(e.target.value))}
                  >
                    {Array.from({ length: 24 }, (_, idx) => idx + 1).map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? '1x (à vista na fatura)' : `${n}x sem juros`}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {mode === 'cash' ? (
              <div className="form-grid" style={{ alignItems: 'center' }}>
                <label>
                  Conta para pagamento
                  <select
                    value={cashAccountId}
                    onChange={(e) => setCashAccountId(Number(e.target.value))}
                  >
                    {bankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} · saldo {money(acc.balanceCents)}
                        {data.profile.enableBusiness && scope === 'all'
                          ? ` (${acc.owner === 'pj' ? 'PJ' : 'PF'})`
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="check" style={{ marginTop: 12 }}>
                  <input
                    type="checkbox"
                    checked={delayIncome}
                    onChange={(e) => setDelayIncome(e.target.checked)}
                  />
                  <span>Simular atraso de 7 dias nos recebimentos</span>
                </label>
              </div>
            ) : (
              <label>
                Cartão de crédito
                <select
                  value={cardAccountId}
                  onChange={(e) => setCardAccountId(Number(e.target.value))}
                >
                  {creditCards.map((c) => (
                    <option key={c.accountId} value={c.accountId}>
                      {c.name}
                      {c.lastFour ? ` •••• ${c.lastFour}` : ''} · disponível{' '}
                      {money(c.limitAvailableCents)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="actions">
              <button type="submit" className="primary" disabled={running}>
                <Icon name="shopping-cart" size={16} />
                {running ? 'Simulando...' : 'Simular agora'}
              </button>
            </div>
          </form>
        )}
      </Card>

      {result && (
        <div className="stack">
          <div className={`callout ${result.canAfford ? 'good' : 'error'}`}>
            <div>
              <strong>
                {result.mode === 'cash'
                  ? result.canAfford
                    ? `Cabe no caixa — ${accountRefLabel(result.accountName)} permanece positiva nos próximos 30 dias.`
                    : `Cuidado — esta compra deixa o caixa negativo nos próximos 30 dias.`
                  : result.canAfford
                    ? `Cabe no limite do ${cardRefLabel(result.accountName)} (${result.installmentsCount}x de ${money(result.installmentCents)}).`
                    : `Atenção — esta compra ultrapassa o limite disponível no ${cardRefLabel(result.accountName)}.`}
              </strong>
            </div>
          </div>

          {result.warnings.map((w, i) => (
            <div className="callout" key={i}>
              {w}
            </div>
          ))}

          {result.mode === 'cash' && result.cashCheck && (
            <>
              <Card title="Comparação dos próximos 30 dias" icon="trending-up">
                <div className="simulation-comparison">
                  <Stat
                    label="Menor saldo sem a compra"
                    value={money(result.cashCheck.minBalanceWithoutCents)}
                    tone={result.cashCheck.minBalanceWithoutCents < 0 ? 'bad' : 'good'}
                    note={`Saldo hoje: ${money(result.cashCheck.currentBalanceCents)}`}
                  />
                  <Stat
                    label="Menor saldo com a compra"
                    value={money(result.cashCheck.minBalanceWithCents)}
                    tone={result.cashCheck.goesNegative ? 'bad' : 'good'}
                    note={
                      result.cashCheck.firstNegativeDate
                        ? `Fica negativo em ${fullDate(result.cashCheck.firstNegativeDate)}`
                        : `Ponto mais baixo em ${fullDate(result.cashCheck.minBalanceDate)}`
                    }
                  />
                </div>

                {result.cashCheck.series.length > 1 && (
                  <>
                    <LineChart
                      height={220}
                      axis
                      label="Projeção de saldo com e sem a compra nos próximos 30 dias"
                      format={money}
                      tickFormat={compactMoney}
                      series={[
                        { name: 'Sem a compra', className: 's-prev' },
                        { name: 'Com a compra', className: 's-main' },
                      ]}
                      points={result.cashCheck.series.map((p) => ({
                        label: dayMonth(p.date),
                        values: [p.withoutCents, p.withCents],
                      }))}
                      xLabels={(idx) => {
                        const list = result.cashCheck!.series;
                        const mid = Math.floor(list.length / 2);
                        if (idx === 0 || idx === mid || idx === list.length - 1) {
                          return dayMonth(list[idx].date);
                        }
                        return null;
                      }}
                    />
                    <Legend
                      items={[
                        { name: 'Sem a compra', className: 's-prev' },
                        { name: 'Com a compra', className: 's-main' },
                      ]}
                    />
                  </>
                )}
              </Card>
            </>
          )}

          {result.mode === 'credit' && result.creditCheck && (
            <>
              <div className="stat-row">
                <Stat
                  label="Cabe no limite?"
                  value={result.creditCheck.fitsLimit ? 'Sim' : 'Não'}
                  tone={result.creditCheck.fitsLimit ? 'good' : 'bad'}
                  note={`Limite total: ${money(result.creditCheck.limitTotalCents)}`}
                />
                <Stat
                  label="Limite disponível antes"
                  value={money(result.creditCheck.limitAvailableBeforeCents)}
                />
                <Stat
                  label="Limite disponível depois"
                  value={money(result.creditCheck.limitAvailableAfterCents)}
                  tone={result.creditCheck.limitAvailableAfterCents < 0 ? 'bad' : 'good'}
                />
                <Stat
                  label="Valor da parcela"
                  value={money(result.installmentCents)}
                  note={`${result.installmentsCount}x · total ${money(result.amountCents)}`}
                />
              </div>

              <Card title="Faturas afetadas mês a mês" icon="credit-card">
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Fatura</th>
                        <th>Vencimento</th>
                        <th>Antes</th>
                        <th>+ Parcela</th>
                        <th>Depois</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.creditCheck.affectedInvoices.map((inv) => (
                        <tr key={inv.month}>
                          <th>{monthLabel(inv.month)}</th>
                          <td>{fullDate(inv.dueDate)}</td>
                          <td className="money">{money(inv.beforeCents)}</td>
                          <td className="money warn">+{money(inv.addedCents)}</td>
                          <td className="money">
                            <strong>{money(inv.afterCents)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}

          {result.assumptions.length > 0 && (
            <details>
              <summary>Premissas consideradas nesta simulação</summary>
              <div className="about">
                {result.assumptions.map((a, idx) => (
                  <p key={idx}>• {a}</p>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

export function BillsTab() {
  const { data, scope, month, openDialog, reload, notify, fail } = useApp();
  const [busyId, setBusyId] = useState<number | null>(null);
  const bills = data.bills;

  async function markBill(bill: BillView, status: 'pago' | 'pendente', transactionId?: number | null) {
    setBusyId(bill.id);
    try {
      await window.friendoApi.bills.pay(bill.id, { month, status, transactionId: transactionId ?? null });
      await reload();
      notify(
        status === 'pago'
          ? transactionId
            ? `"${bill.name}" vinculada ao lançamento e marcada como paga.`
            : `"${bill.name}" marcada como paga.`
          : `"${bill.name}" voltou para a pagar.`,
      );
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao atualizar conta fixa.');
    } finally {
      setBusyId(null);
    }
  }

  async function reactivateBill(bill: BillView) {
    setBusyId(bill.id);
    try {
      await window.friendoApi.bills.update(bill.id, { active: true });
      await reload();
      notify(`"${bill.name}" reativada.`);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao reativar conta fixa.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      <div className="stat-row">
        <Stat label="Total mensal" value={money(bills.totalCents)} />
        <Stat
          label="Pago no mês"
          value={money(bills.paidCents)}
          tone={bills.paidCents > 0 ? 'good' : undefined}
          note={plural(bills.paid.length, 'conta paga', 'contas pagas')}
        />
        <Stat
          label="Falta pagar"
          value={money(bills.pendingCents)}
          tone={bills.pendingCents > 0 ? 'warn' : 'good'}
          note={plural(bills.pending.length, 'conta pendente', 'contas pendentes')}
        />
      </div>

      <Card
        title={`A pagar (${bills.pending.length})`}
        icon="receipt"
        aside={
          <button
            type="button"
            className="primary small"
            onClick={() => openDialog({ kind: 'bill', bill: null })}
          >
            <Icon name="plus" size={14} />
            Nova conta fixa
          </button>
        }
      >
        {bills.pending.length === 0 ? (
          <Empty title="Nenhuma conta fixa pendente neste mês">
            Cadastre contas recorrentes (aluguel, internet, energia, assinaturas) para acompanhar vencimentos.
          </Empty>
        ) : (
          <div>
            {bills.pending.map((bill) => {
              const isBusy = busyId === bill.id;
              return (
                <div className="bill" key={bill.id} style={{ padding: '8px 0' }}>
                  {bill.matchCandidate && (
                    <div className="bill-match">
                      <span>
                        Lançamento parecido encontrado: <b>{bill.matchCandidate.label}</b> (
                        {dayMonth(bill.matchCandidate.date)} ·{' '}
                        <span className="money">
                          {money(Math.abs(bill.matchCandidate.amountCents))}
                        </span>
                        )
                      </span>
                      <button
                        type="button"
                        className="primary small"
                        disabled={isBusy}
                        onClick={() => markBill(bill, 'pago', bill.matchCandidate!.id)}
                      >
                        Vincular
                      </button>
                    </div>
                  )}
                  <Row
                    lead={
                      bill.account ? (
                        <BankLogo slug={bill.account.institutionSlug} size="sm" />
                      ) : (
                        <CategoryIcon slug={bill.category?.slug} />
                      )
                    }
                    title={
                      <>
                        <span>{bill.name}</span>
                        {bill.status === 'atrasado' && <Tag tone="danger">Atrasada</Tag>}
                        {data.profile.enableBusiness && scope === 'all' && (
                          <Tag tone={bill.owner === 'pj' ? 'pj' : 'pf'}>
                            {bill.owner === 'pj' ? 'PJ' : 'PF'}
                          </Tag>
                        )}
                      </>
                    }
                    note={[
                      bill.dueDay ? `Vence dia ${bill.dueDay}` : 'Sem dia fixo',
                      bill.account?.name,
                      bill.category?.name,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    value={bill.amountCents != null ? money(bill.amountCents) : 'Variável'}
                  >
                    <div className="bill-actions">
                      <button
                        type="button"
                        className="small"
                        disabled={isBusy}
                        onClick={() => markBill(bill, 'pago')}
                      >
                        <Icon name="check" size={14} />
                        Marcar paga
                      </button>
                      <button
                        type="button"
                        className="ghost small"
                        disabled={isBusy}
                        onClick={() => openDialog({ kind: 'bill', bill })}
                      >
                        Editar
                      </button>
                    </div>
                  </Row>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {bills.paid.length > 0 && (
        <Card title={`Pagas (${bills.paid.length})`} icon="circle-check">
          <div className="rows">
            {bills.paid.map((bill) => {
              const isBusy = busyId === bill.id;
              return (
                <Row
                  key={bill.id}
                  lead={<CategoryIcon slug={bill.category?.slug} />}
                  title={
                    <>
                      <span>{bill.name}</span>
                      <Tag tone="good">Paga</Tag>
                      {data.profile.enableBusiness && scope === 'all' && (
                        <Tag tone={bill.owner === 'pj' ? 'pj' : 'pf'}>
                          {bill.owner === 'pj' ? 'PJ' : 'PF'}
                        </Tag>
                      )}
                    </>
                  }
                  note={[
                    bill.lastPayment ? `Pago em ${fullDate(bill.lastPayment.date)}` : null,
                    bill.account?.name,
                    bill.category?.name,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  value={money(bill.paidCents ?? bill.amountCents ?? 0)}
                  tone="good"
                >
                  <div className="bill-actions">
                    <button
                      type="button"
                      className="ghost small"
                      disabled={isBusy}
                      onClick={() => markBill(bill, 'pendente')}
                    >
                      Desfazer
                    </button>
                    <button
                      type="button"
                      className="ghost small"
                      disabled={isBusy}
                      onClick={() => openDialog({ kind: 'bill', bill })}
                    >
                      Editar
                    </button>
                  </div>
                </Row>
              );
            })}
          </div>
        </Card>
      )}

      {bills.inactive.length > 0 && (
        <Card title={`Pausadas (${bills.inactive.length})`} icon="clock">
          <div className="rows">
            {bills.inactive.map((bill) => (
              <Row
                key={bill.id}
                lead={<CategoryIcon slug={bill.category?.slug} />}
                title={
                  <>
                    <span>{bill.name}</span>
                    <Tag>Pausada</Tag>
                  </>
                }
                note={bill.category?.name ?? 'Sem categoria'}
                value={bill.amountCents != null ? money(bill.amountCents) : 'Variável'}
                tone="neutral"
              >
                <div className="bill-actions">
                  <button
                    type="button"
                    className="small"
                    disabled={busyId === bill.id}
                    onClick={() => reactivateBill(bill)}
                  >
                    Reativar
                  </button>
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => openDialog({ kind: 'bill', bill })}
                  >
                    Editar
                  </button>
                </div>
              </Row>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

export function BudgetTab() {
  const { data, scope, month, openDialog, showTransactions } = useApp();
  const budgets = data.budgets;
  const remainingTotal = budgets.totalLimitCents - budgets.totalSpentCents;

  const dayMarker =
    month === currentMonthIso() && data.spendingPace.lastDay > 0
      ? data.spendingPace.today / data.spendingPace.lastDay
      : undefined;

  return (
    <div className="stack">
      <div className="stat-row">
        <Stat label="Limites do mês" value={money(budgets.totalLimitCents)} />
        <Stat label="Gasto nas categorias" value={money(budgets.totalSpentCents)} />
        <Stat
          label="Resta no orçamento"
          value={money(remainingTotal)}
          tone={remainingTotal < 0 ? 'bad' : 'good'}
        />
      </div>

      <Card
        title="Limites por categoria"
        icon="wallet"
        aside={
          <button
            type="button"
            className="primary small"
            onClick={() =>
              openDialog({
                kind: 'budget',
                categorySlug: '',
                categoryName: '',
                limitCents: null,
              })
            }
          >
            <Icon name="plus" size={14} />
            Definir limite
          </button>
        }
      >
        {budgets.items.length === 0 ? (
          <Empty title="Nenhum limite configurado para este mês">
            Defina tetos mensais para acompanhar o ritmo de gastos por categoria.
          </Empty>
        ) : (
          <div className="rows">
            {budgets.items.map((item) => {
              const meterTone =
                item.alert === 'estourado'
                  ? 'over'
                  : item.alert === 'atencao'
                    ? 'warn'
                    : 'good';
              return (
                <div className="budget" key={item.id}>
                  <div className="budget-line">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <CategoryIcon slug={item.category.slug} compact />
                      <button
                        type="button"
                        className="link plain"
                        onClick={() => showTransactions({ category: item.category.slug })}
                      >
                        {item.category.name}
                      </button>
                      {item.alert === 'estourado' && <Tag tone="danger">Estourado</Tag>}
                      {item.alert === 'atencao' && <Tag tone="warning">Atenção</Tag>}
                      {data.profile.enableBusiness && scope === 'all' && (
                        <Tag tone={item.owner === 'pj' ? 'pj' : 'pf'}>
                          {item.owner === 'pj' ? 'PJ' : 'PF'}
                        </Tag>
                      )}
                    </div>

                    <div className="actions">
                      <span className="money">
                        <b>{money(item.spentCents)}</b>{' '}
                        <span className="muted">/ {money(item.limitCents)}</span>
                      </span>
                      <button
                        type="button"
                        className="ghost small"
                        onClick={() =>
                          openDialog({
                            kind: 'budget',
                            categorySlug: item.category.slug,
                            categoryName: item.category.name,
                            limitCents: item.limitCents,
                          })
                        }
                      >
                        Editar
                      </button>
                    </div>
                  </div>

                  <Meter
                    value={item.spentCents}
                    max={item.limitCents}
                    marker={dayMarker}
                    tone={meterTone}
                    label={`${item.category.name}: ${Math.round(item.pct)}% usado`}
                  />

                  <div className="budget-line small">
                    <span>{Math.round(item.pct)}% do limite utilizado</span>
                    <span className={`money ${item.remainingCents < 0 ? 'bad' : ''}`}>
                      {item.remainingCents >= 0
                        ? `Restam ${money(item.remainingCents)}`
                        : `Passou ${money(Math.abs(item.remainingCents))}`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {budgets.suggestions.length > 0 && (
        <Card title="Sugestões de limite" icon="sliders">
          <p className="muted" style={{ marginBottom: 10 }}>
            Baseado na sua média recente de gastos em categorias ainda sem limite neste mês.
          </p>
          <div className="rows">
            {budgets.suggestions.map((sug) => (
              <Row
                key={sug.category.id}
                lead={<CategoryIcon slug={sug.category.slug} />}
                title={sug.category.name}
                note={`Média recente: ${money(sug.averageCents)}`}
                value={money(sug.suggestedCents)}
                valueNote="sugestão"
              >
                <button
                  type="button"
                  className="small"
                  onClick={() =>
                    openDialog({
                      kind: 'budget',
                      categorySlug: sug.category.slug,
                      categoryName: sug.category.name,
                      limitCents: sug.suggestedCents,
                    })
                  }
                >
                  Definir
                </button>
              </Row>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

export function GoalsTab() {
  const { data, scope, openDialog, reload, notify, fail } = useApp();
  const [deposits, setDeposits] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const goals = data.goals;
  const totalSaved = goals.reduce((s, g) => s + g.savedCents, 0);
  const totalRemaining = goals.reduce((s, g) => s + g.remainingCents, 0);

  async function handleAddSaved(goal: GoalView, e: React.FormEvent) {
    e.preventDefault();
    const raw = deposits[goal.id] ?? '';
    const cents = Math.abs(parseMoneyToCents(raw));
    if (cents <= 0) {
      fail('Informe um valor válido para guardar.');
      return;
    }
    setBusyId(goal.id);
    try {
      await window.friendoApi.goals.update(goal.id, { addSavedCents: cents });
      setDeposits((prev) => ({ ...prev, [goal.id]: '' }));
      await reload();
      notify(`${money(cents)} adicionados à meta "${goal.name}".`);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao atualizar meta.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      <div className="section-actions">
        <p className="muted">
          Acompanhe reservas, projetos, equipamentos ou viagens com progresso claro mês a mês.
        </p>
        <button
          type="button"
          className="primary"
          onClick={() => openDialog({ kind: 'goal', goal: null })}
        >
          <Icon name="plus" size={16} />
          Nova meta
        </button>
      </div>

      {goals.length > 0 && (
        <div className="stat-row">
          <Stat label="Metas ativas" value={String(goals.length)} />
          <Stat label="Total guardado" value={money(totalSaved)} tone="good" />
          <Stat label="Falta juntar" value={money(totalRemaining)} />
        </div>
      )}

      {goals.length === 0 ? (
        <Card>
          <Empty title="Nenhuma meta cadastrada ainda">
            Crie sua primeira meta (por exemplo: reserva de emergência, equipamento ou viagem).
          </Empty>
          <div className="actions" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              className="primary"
              onClick={() => openDialog({ kind: 'goal', goal: null })}
            >
              <Icon name="plus" size={16} />
              Criar primeira meta
            </button>
          </div>
        </Card>
      ) : (
        <div className="grid-2">
          {goals.map((goal) => (
            <Card
              key={goal.id}
              title={goal.name}
              icon="target"
              aside={
                <div className="actions">
                  <Tag>{GOAL_KIND_LABELS[goal.kind]}</Tag>
                  {data.profile.enableBusiness && scope === 'all' && (
                    <Tag tone={goal.owner === 'pj' ? 'pj' : 'pf'}>
                      {goal.owner === 'pj' ? 'PJ' : 'PF'}
                    </Tag>
                  )}
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => openDialog({ kind: 'goal', goal })}
                  >
                    Editar
                  </button>
                </div>
              }
            >
              <div className="lead">
                <b className="money good">{money(goal.savedCents)}</b>
                <span className="muted">
                  de <span className="money">{money(goal.targetCents)}</span> (
                  {Math.round(goal.progressPct)}%)
                </span>
              </div>

              <Meter
                value={goal.savedCents}
                max={goal.targetCents}
                tone={goal.progressPct >= 100 ? 'good' : undefined}
                label={`Progresso de ${goal.name}: ${Math.round(goal.progressPct)}%`}
              />

              <p className="muted" style={{ marginTop: 10 }}>
                {goal.remainingCents > 0
                  ? `Faltam ${money(goal.remainingCents)}`
                  : 'Meta concluída!'}
                {goal.deadline ? ` · Prazo: ${fullDate(goal.deadline)}` : ''}
                {goal.monthlyNeededCents > 0 && goal.remainingCents > 0
                  ? ` · Precisa guardar ${money(goal.monthlyNeededCents)}/mês`
                  : ''}
              </p>

              {goal.notes && (
                <p className="muted" style={{ marginTop: 6 }}>
                  {goal.notes}
                </p>
              )}

              <form className="inline-form" onSubmit={(e) => handleAddSaved(goal, e)}>
                <label>
                  Registrar valor guardado (R$)
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Ex.: 200,00"
                    value={deposits[goal.id] ?? ''}
                    onChange={(e) =>
                      setDeposits((prev) => ({ ...prev, [goal.id]: e.target.value }))
                    }
                    disabled={busyId === goal.id}
                  />
                </label>
                <button type="submit" className="small" disabled={busyId === goal.id}>
                  Guardar
                </button>
              </form>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function LoansTab() {
  const { data, scope, openDialog, reload, notify, fail } = useApp();
  const [busyId, setBusyId] = useState<number | null>(null);

  const activeLoans = useMemo(() => data.loans.filter((l) => !l.settled), [data.loans]);
  const settledLoans = useMemo(() => data.loans.filter((l) => l.settled), [data.loans]);

  const totalOpenCents = activeLoans.reduce((s, l) => s + l.remainingCents, 0);
  const monthlyActiveCents = activeLoans.reduce((s, l) => s + l.monthlyCents, 0);

  async function incrementPaid(loan: LoanView) {
    setBusyId(loan.id);
    try {
      const nextPaid = Math.min(loan.months, loan.paidMonths + 1);
      const isNowSettled = nextPaid >= loan.months;
      await window.friendoApi.loans.update(loan.id, {
        paidMonths: nextPaid,
        settled: isNowSettled,
        settledDate: isNowSettled ? todayIso() : null,
      });
      await reload();
      notify(
        isNowSettled
          ? `"${loan.name}" quitado! Todas as parcelas foram pagas.`
          : `Parcela ${nextPaid}/${loan.months} marcada como paga em "${loan.name}".`,
      );
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao atualizar empréstimo.');
    } finally {
      setBusyId(null);
    }
  }

  async function settleLoan(loan: LoanView) {
    setBusyId(loan.id);
    try {
      await window.friendoApi.loans.update(loan.id, {
        paidMonths: loan.months,
        settled: true,
        settledDate: todayIso(),
      });
      await reload();
      notify(`"${loan.name}" marcado como quitado.`);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao quitar empréstimo.');
    } finally {
      setBusyId(null);
    }
  }

  async function reopenLoan(loan: LoanView) {
    setBusyId(loan.id);
    try {
      await window.friendoApi.loans.update(loan.id, {
        settled: false,
        settledDate: null,
        paidMonths: Math.min(loan.paidMonths, Math.max(0, loan.months - 1)),
      });
      await reload();
      notify(`"${loan.name}" reaberto.`);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao reabrir empréstimo.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      <div className="stat-row">
        <Stat
          label="Total em aberto"
          value={money(totalOpenCents)}
          tone={totalOpenCents > 0 ? 'warn' : 'good'}
          note={plural(activeLoans.length, 'contrato ativo', 'contratos ativos')}
        />
        <Stat label="Parcela mensal ativa" value={money(monthlyActiveCents)} />
        <Stat label="Encerrados" value={String(settledLoans.length)} tone="good" />
      </div>

      <Card
        title="Empréstimos e parcelamentos"
        icon="hand-coins"
        aside={
          <button
            type="button"
            className="primary small"
            onClick={() => openDialog({ kind: 'loan', loan: null })}
          >
            <Icon name="plus" size={14} />
            Novo empréstimo
          </button>
        }
      >
        {activeLoans.length === 0 ? (
          <Empty title="Nenhum empréstimo em aberto">
            Registre financiamentos, empréstimos ou acordos parcelados fora do cartão para controlar o saldo restante.
          </Empty>
        ) : (
          <div className="rows">
            {activeLoans.map((loan) => {
              const isBusy = busyId === loan.id;
              return (
                <div
                  key={loan.id}
                  style={{
                    padding: '12px 0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div className="budget-line">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{loan.name}</strong>
                      <Tag>{loan.lender}</Tag>
                      {data.profile.enableBusiness && scope === 'all' && (
                        <Tag tone={loan.owner === 'pj' ? 'pj' : 'pf'}>
                          {loan.owner === 'pj' ? 'PJ' : 'PF'}
                        </Tag>
                      )}
                    </div>
                    <div className="row-value">
                      <b className="money">{money(loan.remainingCents)}</b>
                      <small className="money">{money(loan.monthlyCents)}/mês</small>
                    </div>
                  </div>

                  <Meter
                    value={loan.paidMonths}
                    max={loan.months}
                    tone={loan.paidMonths >= loan.months ? 'good' : undefined}
                    label={`${loan.paidMonths} de ${loan.months} parcelas pagas`}
                  />

                  <div className="budget-line small">
                    <span>
                      {loan.paidMonths} de {loan.months} parcelas pagas · 1º vencimento{' '}
                      {fullDate(loan.firstDueDate)}
                    </span>
                    <span className="money">
                      Total contratado: {money(loan.totalCents)}
                    </span>
                  </div>

                  {loan.notes && <p className="muted">{loan.notes}</p>}

                  <div className="actions">
                    <button
                      type="button"
                      className="small"
                      disabled={isBusy}
                      onClick={() => incrementPaid(loan)}
                    >
                      <Icon name="check" size={14} />
                      Marcar +1 parcela paga
                    </button>
                    <ConfirmButton
                      label="Quitar"
                      confirmLabel="Confirmar quitação"
                      disabled={isBusy}
                      onConfirm={() => settleLoan(loan)}
                    />
                    <button
                      type="button"
                      className="ghost small"
                      disabled={isBusy}
                      onClick={() => openDialog({ kind: 'loan', loan })}
                    >
                      Editar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {settledLoans.length > 0 && (
        <Card title={`Encerrados (${settledLoans.length})`} icon="circle-check">
          <div className="rows">
            {settledLoans.map((loan) => (
              <Row
                key={loan.id}
                title={
                  <>
                    <span>{loan.name}</span>
                    <Tag tone="good">Quitado</Tag>
                  </>
                }
                note={`${loan.lender} · ${loan.months} parcelas${
                  loan.settledDate ? ` · quitado em ${fullDate(loan.settledDate)}` : ''
                }`}
                value={money(loan.totalCents)}
                tone="neutral"
              >
                <div className="bill-actions">
                  <button
                    type="button"
                    className="ghost small"
                    disabled={busyId === loan.id}
                    onClick={() => reopenLoan(loan)}
                  >
                    Reabrir
                  </button>
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => openDialog({ kind: 'loan', loan })}
                  >
                    Editar
                  </button>
                </div>
              </Row>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

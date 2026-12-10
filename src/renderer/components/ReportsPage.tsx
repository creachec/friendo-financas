import React, { useMemo } from 'react';
import {
  compactMoney,
  dayMonth,
  money,
  monthLabel,
  monthShort,
  plural,
  prettyName,
  signedMoney,
} from '@shared/format';
import { useApp } from '../context';
import { BarChart, Legend, LineChart, RankList } from './Charts';
import { Card, Empty, Meter, Stat } from './Primitives';

function diffLabel(current: number, previous: number, prevMonthName: string): string {
  if (previous <= 0) {
    return current > 0 ? `Novo gasto frente a ${prevMonthName}` : '';
  }
  const diff = current - previous;
  const pct = Math.round((diff / previous) * 100);
  if (diff === 0) return `Igual a ${prevMonthName}`;
  return `${pct > 0 ? '+' : ''}${pct}% (${signedMoney(diff)}) vs ${prevMonthName}`;
}

export function ReportsPage() {
  const { data, scope, month, go, showTransactions } = useApp();

  const topDestinations = useMemo(() => {
    const byDest = new Map<string, { label: string; cents: number; count: number }>();
    for (const tx of data.transactions.items) {
      if (tx.type !== 'despesa' || tx.kind === 'ajuste_inicial') continue;
      const raw = tx.merchant || tx.counterparty || tx.description || 'Outros';
      const label = prettyName(raw);
      const key = label.toLocaleLowerCase('pt-BR');
      const cur = byDest.get(key) ?? { label, cents: 0, count: 0 };
      cur.cents += Math.abs(tx.amountCents);
      cur.count += 1;
      byDest.set(key, cur);
    }
    return Array.from(byDest.entries())
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => b.cents - a.cents)
      .slice(0, 8);
  }, [data.transactions.items]);

  const paymentSplit = useMemo(() => {
    let cashDebitCents = 0;
    let cashDebitCount = 0;
    let creditCardCents = 0;
    let creditCardCount = 0;

    for (const tx of data.transactions.items) {
      if (tx.type !== 'despesa' || tx.kind === 'ajuste_inicial') continue;
      const val = Math.abs(tx.amountCents);
      if (tx.account.kind === 'cartao_credito') {
        creditCardCents += val;
        creditCardCount += 1;
      } else {
        cashDebitCents += val;
        cashDebitCount += 1;
      }
    }
    const total = cashDebitCents + creditCardCents;
    return {
      cashDebitCents,
      cashDebitCount,
      creditCardCents,
      creditCardCount,
      total,
      cashPct: total > 0 ? Math.round((cashDebitCents / total) * 100) : 0,
      creditPct: total > 0 ? Math.round((creditCardCents / total) * 100) : 0,
    };
  }, [data.transactions.items]);

  const prevMonthShort = monthShort(data.categoriesComparison.previousMonth);

  const categoryRankItems = useMemo(
    () =>
      data.categoriesComparison.items
        .filter((item) => item.spentCents > 0)
        .slice(0, 10)
        .map((item) => ({
          key: item.slug,
          label: item.name,
          category: item.slug,
          value: item.spentCents,
          display: money(item.spentCents),
          note: `${plural(item.count, 'lançamento', 'lançamentos')} · ${diffLabel(
            item.spentCents,
            item.previousCents,
            prevMonthShort,
          )}`,
          onClick: () => showTransactions({ category: item.slug }),
        })),
    [data.categoriesComparison.items, prevMonthShort, showTransactions],
  );

  const destinationRankItems = useMemo(
    () =>
      topDestinations.map((dest) => ({
        key: dest.key,
        label: dest.label,
        value: dest.cents,
        display: money(dest.cents),
        note: plural(dest.count, 'lançamento', 'lançamentos'),
        onClick: () => showTransactions({ search: dest.label }),
      })),
    [topDestinations, showTransactions],
  );

  const trendRows = useMemo(
    () =>
      data.monthlyTrend.map((m) => ({
        label: `${monthShort(m.month)}/${m.month.slice(2, 4)}`,
        hint: m.partial ? 'Mês em andamento' : undefined,
        values: [m.incomeCents, m.expenseCents],
      })),
    [data.monthlyTrend],
  );

  if (scope === 'pj') {
    const bo = data.businessOverview;
    return (
      <div className="stack">
        <div className="stat-row">
          <Stat
            label="Faturamento do mês"
            value={money(bo.revenueMonthCents)}
            tone="good"
          />
          <Stat
            label="Despesas operacionais"
            value={money(bo.expensesMonthCents)}
          />
          <Stat
            label="Lucro operacional"
            value={signedMoney(bo.operatingProfitCents)}
            tone={bo.operatingProfitCents >= 0 ? 'good' : 'bad'}
          />
          <Stat
            label="Retiradas / Pró-labore"
            value={money(bo.withdrawalsMonthCents)}
            note={`Caixa retido: ${signedMoney(bo.retainedCashMonthCents)}`}
          />
        </div>

        <Card
          title={`Resumo Empresarial (DRE Simplificada) — ${monthLabel(month)}`}
          icon="receipt"
        >
          <dl className="ledger">
            <div>
              <dt>Receitas / Faturamento</dt>
              <dd className="money good">+{money(bo.revenueMonthCents)}</dd>
            </div>
            <div>
              <dt>− Despesas operacionais</dt>
              <dd className="money">−{money(bo.expensesMonthCents)}</dd>
            </div>
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <dt>
                <strong>= Lucro operacional</strong>
              </dt>
              <dd className={`money ${bo.operatingProfitCents >= 0 ? 'good' : 'bad'}`}>
                <strong>{signedMoney(bo.operatingProfitCents)}</strong>
              </dd>
            </div>
            <div>
              <dt>− Retiradas / Pró-labore para conta pessoal</dt>
              <dd className="money">−{money(bo.withdrawalsMonthCents)}</dd>
            </div>
            <div className="total">
              <dt>= Caixa retido na empresa no mês</dt>
              <dd className={`money ${bo.retainedCashMonthCents >= 0 ? 'good' : 'bad'}`}>
                {signedMoney(bo.retainedCashMonthCents)}
              </dd>
            </div>
          </dl>
        </Card>

        <Card title="Tendência empresarial (últimos 6 meses)" icon="bars">
          {trendRows.length === 0 ? (
            <Empty title="Sem histórico suficiente ainda" />
          ) : (
            <>
              <BarChart
                height={220}
                label="Faturamento e despesas empresariais nos últimos 6 meses"
                format={money}
                tickFormat={compactMoney}
                series={[
                  { name: 'Faturamento', className: 's-in' },
                  { name: 'Despesas', className: 's-main' },
                ]}
                rows={trendRows}
              />
              <Legend
                items={[
                  { name: 'Faturamento', className: 's-in' },
                  { name: 'Despesas', className: 's-main' },
                ]}
              />

              <div className="table-scroll" style={{ marginTop: 16 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Mês</th>
                      <th>Faturamento</th>
                      <th>Despesas</th>
                      <th>Retiradas</th>
                      <th>Saldo final</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.monthlyTrend.map((m) => (
                      <tr key={m.month}>
                        <th>
                          {monthLabel(m.month)}
                          {m.partial ? ' (parcial)' : ''}
                        </th>
                        <td className="money good">{money(m.incomeCents)}</td>
                        <td className="money">{money(m.expenseCents)}</td>
                        <td className="money">{money(m.withdrawalsCents)}</td>
                        <td className="money">
                          {m.closingCents != null ? money(m.closingCents) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>

        <div className="grid-2">
          <Card title="Despesas por categoria (PJ)" icon="list">
            {categoryRankItems.length === 0 ? (
              <Empty title="Nenhuma despesa empresarial neste mês" />
            ) : (
              <RankList items={categoryRankItems} />
            )}
          </Card>

          <Card title="Maiores fornecedores e destinos" icon="building-2">
            {destinationRankItems.length === 0 ? (
              <Empty title="Nenhum destino registrado neste mês" />
            ) : (
              <RankList items={destinationRankItems} />
            )}
          </Card>
        </div>
      </div>
    );
  }

  // Escopo 'pessoal' ou 'all'
  return (
    <div className="stack">
      <div className="stat-row">
        <Stat
          label="Entradas no mês"
          value={money(data.summary.monthIncomeCents)}
          tone="good"
        />
        <Stat label="Gastos no mês" value={money(data.summary.monthExpenseCents)} />
        <Stat
          label="Variação líquida"
          value={signedMoney(data.summary.monthNetCents)}
          tone={data.summary.monthNetCents >= 0 ? 'good' : 'bad'}
        />
        {scope === 'all' && data.profile.enableBusiness && (
          <Stat
            label="Retiradas / Pró-labore"
            value={money(data.businessOverview.withdrawalsMonthCents)}
            note="Transferido da empresa para o pessoal"
          />
        )}
      </div>

      {scope === 'all' && data.profile.enableBusiness && (
        <div className="dual-hero">
          <div className="dual-box">
            <span className="muted">Pessoal (PF)</span>
            <div className="big-val money">{money(data.summary.personalCashCents)}</div>
            <p className="muted">
              Saldo em contas pessoais · faturas abertas gerais:{' '}
              <span className="money">{money(data.summary.openInvoicesTotalCents)}</span>
            </p>
          </div>
          <div className="dual-box pj-box">
            <span className="muted">
              Empresarial ({data.profile.companyName || 'PJ'})
            </span>
            <div className="big-val money">{money(data.summary.businessCashCents)}</div>
            <p className="muted">
              Faturamento: <span className="money">{money(data.businessOverview.revenueMonthCents)}</span>{' '}
              · Lucro op.:{' '}
              <span className="money">{signedMoney(data.businessOverview.operatingProfitCents)}</span>
            </p>
          </div>
        </div>
      )}

      <div className="grid-2">
        <Card title="Entradas x Gastos (6 meses)" icon="bars">
          {trendRows.length === 0 ? (
            <Empty title="Sem histórico de meses ainda" />
          ) : (
            <>
              <BarChart
                height={210}
                label="Entradas e gastos nos últimos 6 meses"
                format={money}
                tickFormat={compactMoney}
                series={[
                  { name: 'Entradas', className: 's-in' },
                  { name: 'Gastos', className: 's-main' },
                ]}
                rows={trendRows}
              />
              <Legend
                items={[
                  { name: 'Entradas', className: 's-in' },
                  { name: 'Gastos', className: 's-main' },
                ]}
              />
            </>
          )}
        </Card>

        <Card title="Evolução do saldo" icon="trending-up">
          {data.balanceSeries.length < 2 ? (
            <Empty title="Sem histórico suficiente no período" />
          ) : (
            <LineChart
              height={210}
              axis
              label="Evolução do saldo em contas"
              format={money}
              tickFormat={compactMoney}
              series={[{ name: 'Saldo', className: 's-main' }]}
              points={data.balanceSeries.map((pt) => ({
                label: dayMonth(pt.date),
                values: [pt.cents],
              }))}
              xLabels={(idx) => {
                const len = data.balanceSeries.length;
                const mid = Math.floor(len / 2);
                if (idx === 0 || idx === mid || idx === len - 1) {
                  return dayMonth(data.balanceSeries[idx].date);
                }
                return null;
              }}
            />
          )}
        </Card>
      </div>

      <div className="grid-2">
        <Card
          title="Por categoria"
          icon="list"
          aside={
            <span className="muted">
              Comparado com {monthLabel(data.categoriesComparison.previousMonth).toLocaleLowerCase('pt-BR')}
            </span>
          }
        >
          {categoryRankItems.length === 0 ? (
            <Empty title="Nenhuma despesa registrada neste mês" />
          ) : (
            <RankList items={categoryRankItems} />
          )}
        </Card>

        <Card title="Maiores destinos" icon="shopping-cart">
          {destinationRankItems.length === 0 ? (
            <Empty title="Nenhum destino registrado neste mês" />
          ) : (
            <RankList items={destinationRankItems} />
          )}
        </Card>
      </div>

      <Card
        title="Meios de pagamento no mês (Débito / Dinheiro vs Cartão de Crédito)"
        icon="credit-card"
        aside={
          <button
            type="button"
            className="link"
            onClick={() => go('contas', 'cartoes')}
          >
            Ver faturas dos cartões
          </button>
        }
      >
        {paymentSplit.total === 0 ? (
          <Empty title="Nenhuma despesa no mês para comparar meios de pagamento" />
        ) : (
          <div className="grid-2">
            <div>
              <div className="budget-line">
                <strong>Débito, Pix e Dinheiro</strong>
                <span className="money">
                  <b>{money(paymentSplit.cashDebitCents)}</b> ({paymentSplit.cashPct}%)
                </span>
              </div>
              <Meter
                value={paymentSplit.cashDebitCents}
                max={paymentSplit.total}
                tone="good"
                label={`Débito, Pix e Dinheiro: ${paymentSplit.cashPct}%`}
              />
              <p className="muted" style={{ marginTop: 6 }}>
                {plural(paymentSplit.cashDebitCount, 'despesa direta em conta', 'despesas diretas em conta')}
              </p>
            </div>

            <div>
              <div className="budget-line">
                <strong>Cartão de Crédito</strong>
                <span className="money">
                  <b>{money(paymentSplit.creditCardCents)}</b> ({paymentSplit.creditPct}%)
                </span>
              </div>
              <Meter
                value={paymentSplit.creditCardCents}
                max={paymentSplit.total}
                tone={paymentSplit.creditPct > 70 ? 'warn' : undefined}
                label={`Cartão de Crédito: ${paymentSplit.creditPct}%`}
              />
              <p className="muted" style={{ marginTop: 6 }}>
                {plural(paymentSplit.creditCardCount, 'lançamento em fatura', 'lançamentos em fatura')}
              </p>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

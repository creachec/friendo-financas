import React, { useEffect, useMemo, useState } from 'react';
import type {
  RuleView,
  TxFilterParams,
  TxListResult,
  TxType,
  TxView,
} from '@shared/types';
import {
  compactMoney,
  dayMonth,
  fullDate,
  money,
  monthRange,
  plural,
  prettyName,
  signedMoney,
  todayIso,
  weekdayDate,
} from '@shared/format';
import { useApp } from '../context';
import { BankLogo } from './BankLogo';
import {
  Card,
  CategoryIcon,
  ConfirmButton,
  Empty,
  Icon,
  Row,
  Segmented,
  Stat,
  Tag,
} from './Primitives';

const TX_TYPE_LABELS: Record<TxType, string> = {
  despesa: 'Despesa',
  receita: 'Receita',
  transferencia_interna: 'Transferência interna',
  retirada_prolabore: 'Retirada / Pró-labore',
  pagamento_fatura: 'Pagamento de fatura',
  estorno: 'Estorno',
};

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function formatInvoiceTag(invoiceMonth: string): string {
  if (!invoiceMonth || invoiceMonth.length < 7) return 'Fatura';
  return `Fatura ${invoiceMonth.slice(5, 7)}/${invoiceMonth.slice(2, 4)}`;
}

function txDisplayTitle(tx: TxView): string {
  return prettyName(tx.merchant || tx.counterparty || tx.description || 'Lançamento');
}

function txValueTone(tx: TxView): string {
  if (tx.type === 'transferencia_interna' || tx.type === 'pagamento_fatura') return 'neutral';
  if (tx.type === 'retirada_prolabore') return tx.amountCents > 0 ? 'good' : 'neutral';
  if (tx.amountCents > 0) return 'good';
  return '';
}

function txSubtitle(tx: TxView): string {
  const parts: string[] = [tx.account.name];
  if (tx.category?.name) {
    parts.push(tx.category.name);
  } else {
    parts.push('Sem categoria');
  }
  const titleNorm = txDisplayTitle(tx).toLowerCase();
  const descClean = prettyName(tx.description || '');
  if (descClean && descClean.toLowerCase() !== titleNorm && descClean.length <= 64) {
    parts.push(descClean);
  }
  return parts.join(' · ');
}

export function TxList({ items }: { items: TxView[] }) {
  const { data, scope, openDialog } = useApp();
  const showOwnerBadge = data.profile.enableBusiness && scope === 'all';

  const groups = useMemo(() => {
    const map = new Map<string, TxView[]>();
    for (const tx of items) {
      const list = map.get(tx.date);
      if (list) list.push(tx);
      else map.set(tx.date, [tx]);
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [items]);

  if (items.length === 0) {
    return (
      <Empty title="Nenhum lançamento encontrado">
        Ajuste os filtros acima ou registre uma nova movimentação.
      </Empty>
    );
  }

  return (
    <div>
      {groups.map(([date, list]) => {
        const flowItems = list.filter(
          (tx) =>
            tx.type !== 'transferencia_interna' &&
            tx.type !== 'pagamento_fatura' &&
            tx.kind !== 'ajuste_inicial',
        );
        const dayTotal = (flowItems.length > 0 ? flowItems : list).reduce(
          (sum, tx) => sum + tx.amountCents,
          0,
        );
        return (
          <div className="day" key={date}>
            <div className="day-head">
              <span>{weekdayDate(date)}</span>
              <span className="money">{signedMoney(dayTotal)}</span>
            </div>
            <div className="rows">
              {list.map((tx) => (
                <Row
                  key={tx.id}
                  lead={<BankLogo slug={tx.account.institutionSlug} size="sm" />}
                  title={
                    <>
                      <span>{txDisplayTitle(tx)}</span>
                      {tx.installmentNumber != null &&
                        tx.installmentTotal != null &&
                        tx.installmentTotal > 1 && (
                          <Tag tone="info">
                            Parcela {tx.installmentNumber}/{tx.installmentTotal}
                          </Tag>
                        )}
                      {showOwnerBadge && (
                        <Tag tone={tx.account.owner === 'pj' ? 'pj' : 'pf'}>
                          {tx.account.owner === 'pj' ? 'PJ' : 'PF'}
                        </Tag>
                      )}
                      {tx.invoiceMonth && <Tag>{formatInvoiceTag(tx.invoiceMonth)}</Tag>}
                      {tx.status === 'a_revisar' && <Tag tone="warning">A revisar</Tag>}
                      {tx.type === 'retirada_prolabore' && <Tag tone="info">Pró-labore</Tag>}
                      {tx.type === 'pagamento_fatura' && <Tag>Pagamento fatura</Tag>}
                      {tx.type === 'transferencia_interna' && <Tag>Transferência</Tag>}
                      {tx.type === 'estorno' && <Tag tone="good">Estorno</Tag>}
                    </>
                  }
                  note={
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      {tx.category?.slug && <CategoryIcon slug={tx.category.slug} compact />}
                      <span>{txSubtitle(tx)}</span>
                    </span>
                  }
                  value={signedMoney(tx.amountCents)}
                  valueNote={tx.time ? tx.time.slice(0, 5) : undefined}
                  tone={txValueTone(tx)}
                  onClick={() => openDialog({ kind: 'tx', tx })}
                  label={`Abrir lançamento ${txDisplayTitle(tx)}`}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function TransactionsTab() {
  const {
    data,
    scope,
    month,
    txFilters,
    setTxFilters,
    openDialog,
    notify,
    fail,
  } = useApp();

  const [allMonths, setAllMonths] = useState(false);
  const [searchInput, setSearchInput] = useState(txFilters.search ?? '');
  const [debouncedSearch, setDebouncedSearch] = useState(txFilters.search ?? '');
  const [result, setResult] = useState<TxListResult>(data.transactions);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setSearchInput((prev) => {
      const next = txFilters.search ?? '';
      return prev === next ? prev : next;
    });
    setDebouncedSearch(txFilters.search ?? '');
  }, [txFilters.search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const hasExtraFilters = Boolean(
    allMonths ||
      txFilters.from ||
      txFilters.to ||
      txFilters.account ||
      txFilters.category ||
      txFilters.type ||
      txFilters.status ||
      txFilters.origin ||
      txFilters.invoiceMonth ||
      txFilters.onlyInstallments ||
      debouncedSearch.trim(),
  );

  const effectiveFilter = useMemo<TxFilterParams>(() => {
    const filter: TxFilterParams = {
      scope,
      limit: 500,
    };
    if (!allMonths && !txFilters.from && !txFilters.to && !txFilters.invoiceMonth) {
      filter.month = month;
    }
    if (txFilters.from) filter.from = txFilters.from;
    if (txFilters.to) filter.to = txFilters.to;
    if (txFilters.account) filter.account = txFilters.account;
    if (txFilters.category) filter.category = txFilters.category;
    if (txFilters.type) filter.type = txFilters.type;
    if (txFilters.status) filter.status = txFilters.status;
    if (txFilters.origin) filter.origin = txFilters.origin;
    if (txFilters.invoiceMonth) filter.invoiceMonth = txFilters.invoiceMonth;
    if (txFilters.onlyInstallments) filter.onlyInstallments = true;
    if (debouncedSearch.trim()) filter.search = debouncedSearch.trim();
    return filter;
  }, [scope, month, allMonths, txFilters, debouncedSearch]);

  useEffect(() => {
    let active = true;
    if (!hasExtraFilters && data.transactions.total <= data.transactions.items.length) {
      setResult(data.transactions);
      setLoading(false);
      return;
    }
    setLoading(true);
    window.friendoApi.transactions
      .list(effectiveFilter)
      .then((res) => {
        if (active) setResult(res);
      })
      .catch((err) => {
        if (active) fail(err instanceof Error ? err.message : 'Erro ao buscar lançamentos.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [effectiveFilter, hasExtraFilters, data, fail]);

  function updateFilter(patch: Partial<TxFilterParams>) {
    setTxFilters({ ...txFilters, ...patch });
  }

  function clearFilters() {
    setAllMonths(false);
    setSearchInput('');
    setDebouncedSearch('');
    setTxFilters({});
  }

  async function handleExportCsv() {
    setExporting(true);
    try {
      const res = await window.friendoApi.transactions.exportCsv(effectiveFilter);
      if (res.canceled) return;
      if (res.ok) {
        notify(res.filePath ? `CSV exportado em ${res.filePath}` : 'CSV exportado com sucesso.');
      } else {
        fail('Não foi possível exportar o CSV.');
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao exportar CSV.');
    } finally {
      setExporting(false);
    }
  }

  const activeAccounts = useMemo(
    () => data.summary.accounts.filter((a) => !a.archived),
    [data.summary.accounts],
  );

  return (
    <div className="stack">
      <Card>
        <div className="toolbar">
          <input
            type="search"
            aria-label="Buscar lançamentos"
            placeholder="Buscar por estabelecimento, descrição ou nota..."
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
            }}
          />

          <select
            aria-label="Filtrar por conta"
            value={txFilters.account ?? ''}
            onChange={(e) => updateFilter({ account: e.target.value || undefined })}
          >
            <option value="">Todas as contas</option>
            {activeAccounts.map((acc) => (
              <option key={acc.id} value={acc.slug}>
                {acc.name}
                {data.profile.enableBusiness && scope === 'all'
                  ? ` (${acc.owner === 'pj' ? 'PJ' : 'PF'})`
                  : ''}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por categoria"
            value={txFilters.category ?? ''}
            onChange={(e) => updateFilter({ category: e.target.value || undefined })}
          >
            <option value="">Todas as categorias</option>
            {data.categories.map((cat) => (
              <option key={cat.id} value={cat.slug}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por tipo"
            value={txFilters.type ?? ''}
            onChange={(e) => updateFilter({ type: e.target.value || undefined })}
          >
            <option value="">Todos os tipos</option>
            {(Object.keys(TX_TYPE_LABELS) as TxType[]).map((t) => (
              <option key={t} value={t}>
                {TX_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <div className="toolbar-line">
          <label className="check" style={{ margin: 0 }}>
            <input
              type="checkbox"
              checked={Boolean(txFilters.onlyInstallments)}
              onChange={(e) =>
                updateFilter({ onlyInstallments: e.target.checked ? true : undefined })
              }
            />
            <span>Somente parcelados</span>
          </label>

          <label className="check" style={{ margin: 0 }}>
            <input
              type="checkbox"
              checked={allMonths}
              onChange={(e) => setAllMonths(e.target.checked)}
            />
            <span>Todos os meses</span>
          </label>

          {txFilters.from && (
            <Tag tone="info">
              {txFilters.from === txFilters.to
                ? `Dia ${fullDate(txFilters.from)}`
                : `${dayMonth(txFilters.from)} a ${dayMonth(txFilters.to)}`}
            </Tag>
          )}
          {txFilters.invoiceMonth && (
            <Tag tone="info">{formatInvoiceTag(txFilters.invoiceMonth)}</Tag>
          )}
          {txFilters.status === 'a_revisar' && <Tag tone="warning">Somente a revisar</Tag>}

          {hasExtraFilters && (
            <button type="button" className="link" onClick={clearFilters}>
              Limpar filtros
            </button>
          )}

          <span className="spacer" />

          <span className="muted money">
            {loading
              ? 'Carregando...'
              : `${plural(result.total, 'lançamento', 'lançamentos')} · ${signedMoney(result.sumCents)}`}
          </span>

          <button
            type="button"
            className="ghost small"
            onClick={handleExportCsv}
            disabled={exporting || result.items.length === 0}
          >
            <Icon name="download" size={14} />
            {exporting ? 'Exportando...' : 'Exportar CSV'}
          </button>

          <button
            type="button"
            className="primary small"
            onClick={() => openDialog({ kind: 'manual' })}
          >
            <Icon name="plus" size={14} />
            Lançar
          </button>
        </div>

        <TxList items={result.items} />
      </Card>
    </div>
  );
}

export function CalendarTab() {
  const { data, scope, month, showTransactions, fail } = useApp();
  const [items, setItems] = useState<TxView[]>(data.transactions.items);

  useEffect(() => {
    let active = true;
    if (data.transactions.total <= data.transactions.items.length) {
      setItems(data.transactions.items);
      return;
    }
    window.friendoApi.transactions
      .list({ scope, month, limit: 1000 })
      .then((res) => {
        if (active) setItems(res.items);
      })
      .catch((err) => {
        if (active) fail(err instanceof Error ? err.message : 'Erro ao carregar calendário.');
      });
    return () => {
      active = false;
    };
  }, [data.transactions, scope, month, fail]);

  const { lastDay } = monthRange(month);
  const firstWeekday = new Date(`${month}-01T12:00:00`).getDay();
  const today = todayIso();

  const { byDay, maxSpent, spendingDays, totalSpent, totalIncome, biggestDay } = useMemo(() => {
    const map = new Map<
      string,
      { spentCents: number; incomeCents: number; count: number }
    >();
    let sumSpent = 0;
    let sumIncome = 0;

    for (const tx of items) {
      if (tx.kind === 'ajuste_inicial') continue;
      const entry = map.get(tx.date) ?? { spentCents: 0, incomeCents: 0, count: 0 };
      entry.count += 1;
      if (tx.type === 'despesa') {
        const v = Math.abs(tx.amountCents);
        entry.spentCents += v;
        sumSpent += v;
      } else if (
        tx.type === 'receita' ||
        (tx.type === 'retirada_prolabore' && tx.amountCents > 0 && scope === 'pessoal')
      ) {
        const v = Math.max(0, tx.amountCents);
        entry.incomeCents += v;
        sumIncome += v;
      }
      map.set(tx.date, entry);
    }

    let max = 0;
    let maxDate: string | null = null;
    let daysWithSpend = 0;
    for (const [d, stats] of map.entries()) {
      if (stats.spentCents > 0) daysWithSpend += 1;
      if (stats.spentCents > max) {
        max = stats.spentCents;
        maxDate = d;
      }
    }

    return {
      byDay: map,
      maxSpent: max,
      spendingDays: daysWithSpend,
      totalSpent: sumSpent,
      totalIncome: sumIncome,
      biggestDay: maxDate ? { date: maxDate, cents: max } : null,
    };
  }, [items, scope]);

  const leadingBlanks = Array.from({ length: firstWeekday }, (_, i) => i);
  const days = Array.from({ length: lastDay }, (_, idx) => {
    const dayNum = idx + 1;
    const iso = `${month}-${String(dayNum).padStart(2, '0')}`;
    return { dayNum, iso };
  });

  return (
    <div className="stack">
      <div className="stat-row">
        <Stat
          label="Total de gastos no mês"
          value={money(totalSpent)}
          note={plural(spendingDays, 'dia com gasto', 'dias com gasto')}
        />
        <Stat
          label="Entradas no mês"
          value={money(totalIncome)}
          tone={totalIncome > 0 ? 'good' : undefined}
        />
        <Stat
          label="Maior gasto em um dia"
          value={biggestDay ? money(biggestDay.cents) : 'R$ 0,00'}
          note={biggestDay ? `Em ${dayMonth(biggestDay.date)}` : 'Sem despesas no mês'}
        />
        <Stat
          label="Média nos dias com gasto"
          value={spendingDays > 0 ? money(Math.round(totalSpent / spendingDays)) : 'R$ 0,00'}
        />
      </div>

      <Card
        title="Mapa de gastos e entradas por dia"
        icon="calendar-days"
        aside={<span className="muted">Clique em qualquer dia para abrir os lançamentos</span>}
      >
        <div className="calendar">
          {WEEKDAYS.map((w) => (
            <div key={w} className="calendar-head">
              {w}
            </div>
          ))}
          {leadingBlanks.map((idx) => (
            <div key={`blank-${idx}`} aria-hidden="true" />
          ))}
          {days.map(({ dayNum, iso }) => {
            const info = byDay.get(iso);
            const hasActivity = Boolean(info && info.count > 0);
            const intensity =
              info && info.spentCents > 0 && maxSpent > 0
                ? Math.min(32, Math.max(8, Math.round((info.spentCents / maxSpent) * 32)))
                : 0;

            return (
              <button
                key={iso}
                type="button"
                className={`calendar-day ${iso === today ? 'today' : ''}`}
                disabled={!hasActivity}
                style={
                  intensity > 0
                    ? {
                        background: `color-mix(in srgb, var(--primary) ${intensity}%, var(--surface-2))`,
                      }
                    : undefined
                }
                title={
                  info
                    ? `${fullDate(iso)}: ${plural(info.count, 'lançamento', 'lançamentos')} · Gastos ${money(info.spentCents)} · Entradas ${money(info.incomeCents)}`
                    : `${fullDate(iso)}: sem lançamentos`
                }
                onClick={() => showTransactions({ from: iso, to: iso })}
              >
                <span className="calendar-number">{dayNum}</span>
                {info && info.incomeCents > 0 && (
                  <span className="calendar-in" title={`Entradas: ${money(info.incomeCents)}`}>
                    +{compactMoney(info.incomeCents)}
                  </span>
                )}
                {info && info.spentCents > 0 ? (
                  <span className="calendar-value money">{compactMoney(info.spentCents)}</span>
                ) : hasActivity ? (
                  <span className="calendar-value muted">{plural(info!.count, 'mov.', 'movs.')}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

export function ReviewTab() {
  const { data, openDialog, reload, notify, fail } = useApp();
  const [selectedCats, setSelectedCats] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const items = data.review.items;

  function currentCatFor(tx: TxView): string {
    if (tx.id in selectedCats) return selectedCats[tx.id];
    return tx.category?.slug ?? '';
  }

  async function confirmTx(tx: TxView, learn: boolean) {
    setBusyId(tx.id);
    try {
      const catSlug = currentCatFor(tx);
      const res = await window.friendoApi.transactions.update(tx.id, {
        category: catSlug || null,
        status: 'confirmado',
        learn,
        applyToSimilar: learn,
      });
      await reload();
      if (learn && res.learnedRule) {
        const extra =
          res.appliedTo > 0
            ? ` e aplicada a mais ${plural(res.appliedTo, 'lançamento parecido', 'lançamentos parecidos')}`
            : '';
        notify(`Confirmado! Regra "${res.learnedRule.pattern}" aprendida${extra}.`);
      } else {
        notify('Lançamento confirmado.');
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Não foi possível confirmar o lançamento.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      <div className="callout info">
        Aqui aparecem lançamentos sem categoria definida, importados com baixa confiança ou
        alterados após sincronização. Escolha a categoria certa e confirme — ou ensine uma regra
        para os próximos meses.
      </div>

      <Card
        title={`Fila de revisão (${data.review.total})`}
        icon="alert"
      >
        {items.length === 0 ? (
          <Empty title="Tudo revisado!">
            Nenhum lançamento pendente de confirmação neste perfil.
          </Empty>
        ) : (
          <div className="rows">
            {items.map((tx) => {
              const catSlug = currentCatFor(tx);
              const isBusy = busyId === tx.id;
              return (
                <div
                  key={tx.id}
                  style={{
                    padding: '12px 0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div className="row" style={{ padding: 0, minHeight: 0 }}>
                    <BankLogo slug={tx.account.institutionSlug} size="sm" />
                    <div className="row-copy">
                      <button
                        type="button"
                        className="link plain"
                        style={{ justifyContent: 'flex-start', textAlign: 'left' }}
                        onClick={() => openDialog({ kind: 'tx', tx })}
                      >
                        {txDisplayTitle(tx)}
                      </button>
                      <span className="row-note">
                        {fullDate(tx.date)} · {tx.account.name}
                        {tx.reviewReason ? ` · ${tx.reviewReason}` : ''}
                      </span>
                    </div>
                    <div className="row-value">
                      <b className={`money ${txValueTone(tx)}`}>{signedMoney(tx.amountCents)}</b>
                      <small>{TX_TYPE_LABELS[tx.type]}</small>
                    </div>
                  </div>

                  <div className="actions" style={{ paddingLeft: 40 }}>
                    <select
                      aria-label={`Categoria para ${txDisplayTitle(tx)}`}
                      value={catSlug}
                      onChange={(e) =>
                        setSelectedCats((prev) => ({ ...prev, [tx.id]: e.target.value }))
                      }
                      style={{ maxWidth: 260 }}
                      disabled={isBusy}
                    >
                      <option value="">Sem categoria</option>
                      {data.categories.map((cat) => (
                        <option key={cat.id} value={cat.slug}>
                          {cat.name}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      className="small"
                      disabled={isBusy}
                      onClick={() => confirmTx(tx, false)}
                    >
                      <Icon name="check" size={14} />
                      Confirmar
                    </button>

                    <button
                      type="button"
                      className="primary small"
                      disabled={isBusy || !catSlug}
                      onClick={() => confirmTx(tx, true)}
                      title={!catSlug ? 'Selecione uma categoria para aprender a regra' : undefined}
                    >
                      Confirmar e aprender regra
                    </button>

                    <button
                      type="button"
                      className="ghost small"
                      disabled={isBusy}
                      onClick={() => openDialog({ kind: 'tx', tx })}
                    >
                      Editar detalhes
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

const RULE_SOURCE_LABELS: Record<RuleView['source'], string> = {
  aprendida: 'Aprendida',
  seed: 'Padrão',
  heuristica: 'Heurística',
};

function ruleSourceTone(source: RuleView['source']): 'good' | 'info' | undefined {
  if (source === 'aprendida') return 'good';
  if (source === 'seed') return 'info';
  return undefined;
}

export function RulesTab() {
  const { data, reload, notify, fail } = useApp();
  const [pattern, setPattern] = useState('');
  const [category, setCategory] = useState(data.categories[0]?.slug ?? '');
  const [label, setLabel] = useState('');
  const [txType, setTxType] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const [sourceFilter, setSourceFilter] = useState<'all' | RuleView['source']>('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!category && data.categories.length > 0) {
      setCategory(data.categories[0].slug);
    }
  }, [category, data.categories]);

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    const cleanPattern = pattern.trim();
    if (!cleanPattern) {
      fail('Informe o texto que a regra deve procurar.');
      return;
    }
    if (!category) {
      fail('Escolha a categoria de destino.');
      return;
    }
    setSaving(true);
    try {
      await window.friendoApi.rules.create({
        pattern: cleanPattern,
        category,
        label: label.trim() || undefined,
        txType: (txType || null) as TxType | null,
      });
      setPattern('');
      setLabel('');
      setTxType('');
      await reload();
      notify(`Regra "${cleanPattern}" criada.`);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao criar regra.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteRule(rule: RuleView) {
    try {
      await window.friendoApi.rules.remove(rule.id);
      await reload();
      notify(`Regra "${rule.pattern}" removida.`);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao remover regra.');
    }
  }

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.rules.filter((r) => {
      if (sourceFilter !== 'all' && r.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        r.pattern.toLowerCase().includes(q) ||
        r.label.toLowerCase().includes(q) ||
        r.categoryName.toLowerCase().includes(q)
      );
    });
  }, [data.rules, sourceFilter, search]);

  return (
    <div className="stack">
      <Card title="Nova regra automática" icon="sliders">
        <form onSubmit={handleAddRule}>
          <div className="form-grid-3">
            <label>
              Texto na descrição / estabelecimento
              <input
                type="text"
                placeholder="Ex.: SUPERMERCADO CENTRAL"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                required
              />
            </label>

            <label>
              Categoria
              <select value={category} onChange={(e) => setCategory(e.target.value)} required>
                {data.categories.map((cat) => (
                  <option key={cat.id} value={cat.slug}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Nome bonito (opcional)
              <input
                type="text"
                placeholder="Ex.: Mercado do bairro"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
          </div>

          <div className="actions">
            <label style={{ margin: 0, minWidth: 220 }}>
              Tipo (opcional)
              <select value={txType} onChange={(e) => setTxType(e.target.value)}>
                <option value="">Manter tipo automático</option>
                {(Object.keys(TX_TYPE_LABELS) as TxType[]).map((t) => (
                  <option key={t} value={t}>
                    {TX_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>

            <span className="spacer" />

            <button type="submit" className="primary" disabled={saving}>
              <Icon name="plus" size={16} />
              {saving ? 'Salvando...' : 'Adicionar regra'}
            </button>
          </div>
        </form>
      </Card>

      <Card
        title={`Regras cadastradas (${filteredRules.length})`}
        icon="list"
        aside={
          <Segmented
            label="Filtrar origem da regra"
            value={sourceFilter}
            onChange={setSourceFilter}
            options={[
              { id: 'all', label: 'Todas' },
              { id: 'aprendida', label: 'Aprendidas' },
              { id: 'seed', label: 'Padrão' },
              { id: 'heuristica', label: 'Heurísticas' },
            ]}
          />
        }
      >
        <div style={{ marginBottom: 12 }}>
          <input
            type="search"
            aria-label="Buscar regra"
            placeholder="Buscar regra por padrão, nome ou categoria..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filteredRules.length === 0 ? (
          <Empty title="Nenhuma regra encontrada">
            Crie regras acima ou use "Confirmar e aprender regra" na aba A revisar.
          </Empty>
        ) : (
          <div className="rows">
            {filteredRules.map((rule) => (
              <Row
                key={rule.id}
                lead={<CategoryIcon slug={rule.categorySlug} />}
                title={
                  <>
                    <span>{rule.label || rule.pattern}</span>
                    <Tag tone={ruleSourceTone(rule.source)}>
                      {RULE_SOURCE_LABELS[rule.source]}
                    </Tag>
                    {rule.txType && <Tag>{TX_TYPE_LABELS[rule.txType]}</Tag>}
                  </>
                }
                note={`Procura "${rule.pattern}" → ${rule.categoryName} · ${plural(rule.hits, 'uso', 'usos')}`}
              >
                <ConfirmButton
                  label="Excluir"
                  confirmLabel="Confirmar"
                  onConfirm={() => handleDeleteRule(rule)}
                />
              </Row>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

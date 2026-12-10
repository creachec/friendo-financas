import React, { useEffect, useMemo, useState } from 'react';
import type {
  AccountKind,
  AccountView,
  CardBrand,
  CreditCardSummary,
  ImportResultView,
  InvoiceCycleSummary,
  InvoiceStatus,
  TxView,
} from '@shared/types';
import {
  compactMoney,
  dayMonth,
  fullDate,
  money,
  monthLabel,
  monthShort,
  plural,
  prettyName,
  signedMoney,
} from '@shared/format';
import { useApp } from '../context';
import { BankLogo } from './BankLogo';
import { LineChart } from './Charts';
import {
  Card,
  CategoryIcon,
  Empty,
  Icon,
  Meter,
  Row,
  Segmented,
  Stat,
  Tag,
} from './Primitives';

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  conta_corrente: 'Conta corrente',
  poupanca: 'Poupança',
  carteira_digital: 'Carteira digital',
  dinheiro: 'Dinheiro / Caixa',
  beneficios: 'Benefícios',
  cartao_credito: 'Cartão de crédito',
};

const CARD_BRAND_LABELS: Record<CardBrand, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  elo: 'Elo',
  amex: 'Amex',
  hipercard: 'Hipercard',
  outro: 'Outro',
};

const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  aberta: 'Aberta',
  fechada: 'Fechada',
  paga: 'Paga',
  parcial: 'Parcial',
  futura: 'Futura',
};

function invoiceStatusTone(
  status: InvoiceStatus,
): 'good' | 'warning' | 'danger' | 'info' | undefined {
  if (status === 'paga') return 'good';
  if (status === 'fechada') return 'danger';
  if (status === 'parcial') return 'warning';
  if (status === 'aberta') return 'info';
  return undefined;
}

function buildInvoiceStrip(card: CreditCardSummary): InvoiceCycleSummary[] {
  const byMonth = new Map<string, InvoiceCycleSummary>();
  for (const inv of card.pastInvoices.slice(0, 1)) {
    byMonth.set(inv.month, inv);
  }
  for (const inv of card.closedUnpaidInvoices) {
    byMonth.set(inv.month, inv);
  }
  byMonth.set(card.currentInvoice.month, card.currentInvoice);
  for (const inv of card.upcomingInvoices.slice(0, 4)) {
    byMonth.set(inv.month, inv);
  }
  return Array.from(byMonth.values()).sort((a, b) => (a.month < b.month ? -1 : 1));
}

function defaultMonthForCard(card: CreditCardSummary): string {
  if (card.closedUnpaidInvoices.length > 0) {
    return card.closedUnpaidInvoices[0].month;
  }
  return card.currentInvoice.month;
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

export function BalancesTab() {
  const { data, scope, openDialog, showTransactions } = useApp();

  const regularAccounts = useMemo(
    () =>
      data.summary.accounts.filter((a) => !a.archived && a.kind !== 'cartao_credito'),
    [data.summary.accounts],
  );

  const archivedAccounts = useMemo(
    () =>
      data.summary.accounts.filter((a) => a.archived && a.kind !== 'cartao_credito'),
    [data.summary.accounts],
  );

  return (
    <div className="stack">
      <div className="section-actions">
        <p className="muted">
          Contas bancárias, carteiras e dinheiro em espécie. Cartões de crédito ficam na aba
          Cartões para nunca misturar limite com saldo em conta.
        </p>
        <div className="actions">
          <button
            type="button"
            className="primary"
            onClick={() => openDialog({ kind: 'account', account: null })}
          >
            <Icon name="plus" size={16} />
            Nova conta
          </button>
          <button
            type="button"
            onClick={() =>
              openDialog({ kind: 'account', account: null, forceCreditCard: true })
            }
          >
            <Icon name="credit-card" size={16} />
            Novo cartão
          </button>
        </div>
      </div>

      <div className="stat-row">
        <Stat
          label={
            scope === 'pj'
              ? 'Caixa empresarial'
              : scope === 'pessoal'
                ? 'Saldo em contas pessoais'
                : 'Saldo total em contas'
          }
          value={money(data.summary.cashBalanceCents)}
          note={
            scope === 'all' && data.profile.enableBusiness
              ? `Pessoal: ${money(data.summary.personalCashCents)} · Empresa: ${money(data.summary.businessCashCents)}`
              : plural(
                  regularAccounts.filter((a) => !a.restricted).length,
                  'conta ativa',
                  'contas ativas',
                )
          }
        />
        {data.summary.hasBenefitsAccount && (
          <Stat
            label="Benefícios"
            value={money(data.summary.benefitsBalanceCents)}
            note="Separado do saldo livre"
          />
        )}
        <Stat
          label="Faturas abertas dos cartões"
          value={money(data.summary.openInvoicesTotalCents)}
          tone={data.summary.openInvoicesTotalCents > 0 ? 'warn' : undefined}
          note={plural(data.summary.creditCards.length, 'cartão ativo', 'cartões ativos')}
        />
      </div>

      <Card title="Contas ativas" icon="wallet">
        {regularAccounts.length === 0 ? (
          <Empty title="Nenhuma conta cadastrada neste perfil">
            Adicione suas contas bancárias, carteiras digitais ou dinheiro físico para acompanhar os
            saldos.
          </Empty>
        ) : (
          <div className="rows">
            {regularAccounts.map((acc) => (
              <div className="account" key={acc.id}>
                <Row
                  lead={<BankLogo slug={acc.institutionSlug} />}
                  title={
                    <>
                      <button
                        type="button"
                        className="link plain"
                        onClick={() => showTransactions({ account: acc.slug })}
                      >
                        {acc.name}
                      </button>
                      <Tag tone={acc.owner === 'pj' ? 'pj' : 'pf'}>
                        {acc.owner === 'pj' ? 'Empresarial' : 'Pessoal'}
                      </Tag>
                      <Tag>{ACCOUNT_KIND_LABELS[acc.kind]}</Tag>
                      {acc.stale && <Tag tone="warning">Desatualizada</Tag>}
                    </>
                  }
                  note={[
                    acc.lastTransactionDate
                      ? `Último lançamento: ${fullDate(acc.lastTransactionDate)}`
                      : 'Sem lançamentos ainda',
                    acc.lastImportDate ? `Extrato até ${fullDate(acc.lastImportDate)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  value={money(acc.balanceCents)}
                  tone={acc.balanceCents < 0 ? 'bad' : undefined}
                >
                  <div className="actions">
                    <button
                      type="button"
                      className="ghost small"
                      onClick={() => showTransactions({ account: acc.slug })}
                    >
                      Extrato
                    </button>
                    <button
                      type="button"
                      className="ghost small"
                      onClick={() => openDialog({ kind: 'account', account: acc })}
                    >
                      <Icon name="edit" size={14} />
                      Editar
                    </button>
                  </div>
                </Row>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Evolução recente do saldo" icon="trending-up">
        {data.balanceSeries.length < 2 ? (
          <Empty title="Histórico ainda curto">
            Conforme novos lançamentos forem registrados ao longo dos dias, o gráfico de evolução
            aparece aqui.
          </Empty>
        ) : (
          <LineChart
            height={210}
            axis
            label="Evolução do saldo em contas"
            format={money}
            tickFormat={compactMoney}
            series={[{ name: 'Saldo em contas', className: 's-main' }]}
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

      {archivedAccounts.length > 0 && (
        <details>
          <summary>Contas arquivadas ({archivedAccounts.length})</summary>
          <Card className="" title="Arquivadas">
            <div className="rows">
              {archivedAccounts.map((acc) => (
                <Row
                  key={acc.id}
                  lead={<BankLogo slug={acc.institutionSlug} size="sm" />}
                  title={
                    <>
                      <span>{acc.name}</span>
                      <Tag>Arquivada</Tag>
                    </>
                  }
                  value={money(acc.balanceCents)}
                  tone="neutral"
                >
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => openDialog({ kind: 'account', account: acc })}
                  >
                    Gerenciar
                  </button>
                </Row>
              ))}
            </div>
          </Card>
        </details>
      )}
    </div>
  );
}

export function CardsTab() {
  const { data, openDialog, fail } = useApp();
  const cards = data.summary.creditCards;

  const [selectedCardId, setSelectedCardId] = useState<number | null>(
    () => cards[0]?.accountId ?? null,
  );
  const [selectedMonth, setSelectedMonth] = useState<string | null>(() =>
    cards[0] ? defaultMonthForCard(cards[0]) : null,
  );
  const [invoiceDetails, setInvoiceDetails] = useState<{
    invoice: InvoiceCycleSummary;
    transactions: TxView[];
  } | null>(null);
  const [loadingInvoice, setLoadingInvoice] = useState(false);

  useEffect(() => {
    if (cards.length === 0) {
      setSelectedCardId(null);
      setSelectedMonth(null);
      setInvoiceDetails(null);
      return;
    }
    const stillExists = cards.find((c) => c.accountId === selectedCardId);
    if (!stillExists) {
      setSelectedCardId(cards[0].accountId);
      setSelectedMonth(defaultMonthForCard(cards[0]));
    } else if (!selectedMonth) {
      setSelectedMonth(defaultMonthForCard(stillExists));
    }
  }, [cards, selectedCardId, selectedMonth]);

  useEffect(() => {
    if (!selectedCardId || !selectedMonth) return;
    let active = true;
    setLoadingInvoice(true);
    window.friendoApi.cards
      .getInvoiceDetails(selectedCardId, selectedMonth)
      .then((res) => {
        if (active) setInvoiceDetails(res);
      })
      .catch((err) => {
        if (active) {
          fail(err instanceof Error ? err.message : 'Erro ao carregar detalhes da fatura.');
        }
      })
      .finally(() => {
        if (active) setLoadingInvoice(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCardId, selectedMonth, data, fail]);

  const selectedCard = useMemo(
    () => cards.find((c) => c.accountId === selectedCardId) ?? null,
    [cards, selectedCardId],
  );

  const totalUsagePct =
    data.summary.creditLimitTotalCents > 0
      ? (data.summary.creditLimitUsedCents / data.summary.creditLimitTotalCents) * 100
      : 0;

  return (
    <div className="stack">
      <div className="section-actions">
        <p className="muted">
          Compras no cartão consomem seu limite e entram na fatura do ciclo — o saldo bancário só
          muda quando você registra o pagamento da fatura.
        </p>
        <button
          type="button"
          className="primary"
          onClick={() =>
            openDialog({ kind: 'account', account: null, forceCreditCard: true })
          }
        >
          <Icon name="plus" size={16} />
          Novo cartão de crédito
        </button>
      </div>

      <div className="stat-row">
        <Stat label="Limite total" value={money(data.summary.creditLimitTotalCents)} />
        <Stat
          label="Limite utilizado"
          value={money(data.summary.creditLimitUsedCents)}
          tone={totalUsagePct > 85 ? 'bad' : totalUsagePct >= 60 ? 'warn' : undefined}
          note={`${Math.round(totalUsagePct)}% comprometido`}
        />
        <Stat
          label="Limite disponível"
          value={money(data.summary.creditLimitAvailableCents)}
          tone={data.summary.creditLimitAvailableCents > 0 ? 'good' : 'bad'}
        />
        <Stat
          label="Faturas abertas no ciclo"
          value={money(data.summary.openInvoicesTotalCents)}
          note={plural(cards.length, 'cartão', 'cartões')}
        />
      </div>

      {cards.length === 0 ? (
        <Card>
          <Empty title="Nenhum cartão de crédito cadastrado">
            Cadastre seus cartões para controlar limite, melhor dia de compra, compras parceladas e
            faturas futuras.
          </Empty>
          <div className="actions" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              className="primary"
              onClick={() =>
                openDialog({ kind: 'account', account: null, forceCreditCard: true })
              }
            >
              <Icon name="plus" size={16} />
              Cadastrar primeiro cartão
            </button>
          </div>
        </Card>
      ) : (
        <>
          <div className="cc-grid">
            {cards.map((card) => {
              const cardAcc =
                data.summary.accounts.find((a) => a.id === card.accountId) ?? null;
              const strip = buildInvoiceStrip(card);
              const limitTone =
                card.usagePct > 85 ? 'over' : card.usagePct >= 60 ? 'warn' : 'good';
              const payMonth =
                selectedCardId === card.accountId && selectedMonth
                  ? selectedMonth
                  : defaultMonthForCard(card);

              return (
                <article className="cc-card" key={card.accountId}>
                  <div className="cc-head">
                    <div className="cc-title">
                      <BankLogo slug={card.institutionSlug} />
                      <div style={{ minWidth: 0 }}>
                        <h3>{card.name}</h3>
                        <div className="tag-row" style={{ marginBottom: 0, marginTop: 4 }}>
                          {card.lastFour && <Tag>•••• {card.lastFour}</Tag>}
                          {card.cardBrand && <Tag>{CARD_BRAND_LABELS[card.cardBrand]}</Tag>}
                          <Tag tone={card.owner === 'pj' ? 'pj' : 'pf'}>
                            {card.owner === 'pj' ? 'PJ' : 'PF'}
                          </Tag>
                        </div>
                      </div>
                    </div>
                    {cardAcc && (
                      <button
                        type="button"
                        className="ghost small"
                        onClick={() => openDialog({ kind: 'account', account: cardAcc })}
                      >
                        <Icon name="edit" size={14} />
                        Editar
                      </button>
                    )}
                  </div>

                  <div>
                    <div className="cc-limit-row">
                      <span>
                        Usado: <strong className="money">{money(card.limitUsedCents)}</strong> (
                        {Math.round(card.usagePct)}%)
                      </span>
                      <span>
                        Disponível:{' '}
                        <strong
                          className={`money ${card.limitAvailableCents > 0 ? 'good' : 'bad'}`}
                        >
                          {money(card.limitAvailableCents)}
                        </strong>{' '}
                        de {money(card.limitTotalCents)}
                      </span>
                    </div>
                    <Meter
                      value={card.limitUsedCents}
                      max={card.limitTotalCents}
                      tone={limitTone}
                      label={`Limite utilizado em ${card.name}: ${Math.round(card.usagePct)}%`}
                    />
                  </div>

                  <div className="cc-meta">
                    <span>
                      Fecha dia <b>{card.closingDay}</b>
                    </span>
                    <span>
                      Vence dia <b>{card.dueDay}</b>
                    </span>
                    <span>
                      Melhor dia: <b>dia {card.bestPurchaseDay}</b>
                    </span>
                    {card.paymentAccountName && (
                      <span>
                        Conta de pagamento: <b>{card.paymentAccountName}</b>
                      </span>
                    )}
                  </div>

                  <div className="cc-invoice-strip" role="list" aria-label="Linha do tempo de faturas">
                    {strip.map((inv) => {
                      const active =
                        selectedCardId === card.accountId && selectedMonth === inv.month;
                      return (
                        <button
                          key={inv.month}
                          type="button"
                          className={`cc-invoice-pill ${active ? 'active' : ''}`}
                          onClick={() => {
                            setSelectedCardId(card.accountId);
                            setSelectedMonth(inv.month);
                          }}
                        >
                          <small>
                            {monthShort(inv.month)}/{inv.month.slice(2, 4)}
                          </small>
                          <strong className="money">{money(inv.totalCents)}</strong>
                          <Tag tone={invoiceStatusTone(inv.status)}>
                            {INVOICE_STATUS_LABELS[inv.status]}
                          </Tag>
                        </button>
                      );
                    })}
                  </div>

                  <div className="actions">
                    <button
                      type="button"
                      className="small"
                      onClick={() =>
                        openDialog({
                          kind: 'manual',
                          defaultAccountSlug: card.slug,
                          defaultType: 'despesa',
                        })
                      }
                    >
                      <Icon name="plus" size={14} />
                      Lançar compra neste cartão
                    </button>
                    <button
                      type="button"
                      className="ghost small"
                      onClick={() =>
                        openDialog({
                          kind: 'pay-invoice',
                          card,
                          invoiceMonth: payMonth,
                        })
                      }
                    >
                      <Icon name="check" size={14} />
                      Pagar fatura
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {selectedCard && selectedMonth && (
            <Card
              title={`Fatura de ${monthLabel(selectedMonth).toLocaleLowerCase('pt-BR')} — ${selectedCard.name}`}
              icon="credit-card"
              aside={
                <div className="actions">
                  {invoiceDetails && (
                    <Tag tone={invoiceStatusTone(invoiceDetails.invoice.status)}>
                      {INVOICE_STATUS_LABELS[invoiceDetails.invoice.status]}
                    </Tag>
                  )}
                  <button
                    type="button"
                    className="small"
                    onClick={() =>
                      openDialog({
                        kind: 'manual',
                        defaultAccountSlug: selectedCard.slug,
                        defaultType: 'despesa',
                      })
                    }
                  >
                    <Icon name="plus" size={14} />
                    Lançar compra neste cartão
                  </button>
                  <button
                    type="button"
                    className="primary small"
                    onClick={() =>
                      openDialog({
                        kind: 'pay-invoice',
                        card: selectedCard,
                        invoiceMonth: selectedMonth,
                      })
                    }
                  >
                    <Icon name="check" size={14} />
                    Pagar fatura
                  </button>
                </div>
              }
            >
              {loadingInvoice && !invoiceDetails ? (
                <p className="muted">Carregando itens da fatura...</p>
              ) : invoiceDetails ? (
                <>
                  <div className="stat-row plain">
                    <Stat
                      label="Total da fatura"
                      value={money(invoiceDetails.invoice.totalCents)}
                      note={plural(
                        invoiceDetails.invoice.itemsCount,
                        'lançamento',
                        'lançamentos',
                      )}
                    />
                    <Stat
                      label="Já pago"
                      value={money(invoiceDetails.invoice.paidCents)}
                      tone={invoiceDetails.invoice.paidCents > 0 ? 'good' : undefined}
                    />
                    <Stat
                      label="Restante a pagar"
                      value={money(invoiceDetails.invoice.remainingCents)}
                      tone={invoiceDetails.invoice.remainingCents > 0 ? 'warn' : 'good'}
                    />
                    <Stat
                      label="Ciclo"
                      value={`Vence ${dayMonth(invoiceDetails.invoice.dueDate)}`}
                      note={`Fecha em ${fullDate(invoiceDetails.invoice.closingDate)}`}
                    />
                  </div>

                  {invoiceDetails.transactions.length === 0 ? (
                    <Empty title="Nenhum lançamento nesta fatura">
                      Compras e parcelas com vencimento neste ciclo aparecerão aqui.
                    </Empty>
                  ) : (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Data</th>
                            <th style={{ textAlign: 'left' }}>Estabelecimento / Descrição</th>
                            <th style={{ textAlign: 'left' }}>Categoria</th>
                            <th>Parcela</th>
                            <th>Valor</th>
                          </tr>
                        </thead>
                        <tbody>
                          {invoiceDetails.transactions.map((tx) => (
                            <tr
                              key={tx.id}
                              style={{ cursor: 'pointer' }}
                              onClick={() => openDialog({ kind: 'tx', tx })}
                            >
                              <td>{fullDate(tx.date)}</td>
                              <td style={{ textAlign: 'left', whiteSpace: 'normal' }}>
                                <strong>
                                  {prettyName(
                                    tx.merchant || tx.counterparty || tx.description || 'Compra',
                                  )}
                                </strong>
                                {tx.type === 'estorno' && (
                                  <span style={{ marginLeft: 8 }}>
                                    <Tag tone="good">Estorno</Tag>
                                  </span>
                                )}
                              </td>
                              <td style={{ textAlign: 'left' }}>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                  }}
                                >
                                  <CategoryIcon slug={tx.category?.slug} compact />
                                  {tx.category?.name ?? 'Sem categoria'}
                                </span>
                              </td>
                              <td>
                                {tx.installmentNumber != null &&
                                tx.installmentTotal != null &&
                                tx.installmentTotal > 1 ? (
                                  <Tag tone="info">
                                    Parcela {tx.installmentNumber}/{tx.installmentTotal}
                                  </Tag>
                                ) : (
                                  <span className="muted">À vista</span>
                                )}
                              </td>
                              <td
                                className={`money ${tx.type === 'estorno' || tx.amountCents > 0 ? 'good' : ''}`}
                              >
                                {signedMoney(tx.amountCents)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              ) : null}
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result ?? '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

export function ImportTab() {
  const { data, reload, notify, fail } = useApp();
  const activeAccounts = useMemo(
    () => data.summary.accounts.filter((a) => !a.archived),
    [data.summary.accounts],
  );

  const [mode, setMode] = useState<'file' | 'ai_json'>('file');
  const [accountSlug, setAccountSlug] = useState(activeAccounts[0]?.slug ?? '');
  const [fileName, setFileName] = useState('');
  const [contentBase64, setContentBase64] = useState('');

  const [jsonText, setJsonText] = useState('');
  const [defaultAiAccountSlug, setDefaultAiAccountSlug] = useState('');

  const [preview, setPreview] = useState<ImportResultView | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (!accountSlug && activeAccounts.length > 0) {
      setAccountSlug(activeAccounts[0].slug);
    }
  }, [accountSlug, activeAccounts]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setPreview(null);
    if (!file) {
      setFileName('');
      setContentBase64('');
      return;
    }
    try {
      const b64 = await readFileAsBase64(file);
      setFileName(file.name);
      setContentBase64(b64);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao ler o arquivo.');
    }
  }

  async function handleJsonFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setJsonText(text);
      setPreview(null);
    } catch {
      fail('Não foi possível ler o arquivo JSON.');
    }
  }

  async function handlePreviewFile(e: React.FormEvent) {
    e.preventDefault();
    if (!contentBase64 || !fileName) {
      fail('Selecione um arquivo OFX ou CSV primeiro.');
      return;
    }
    if (!accountSlug) {
      fail('Escolha a conta ou cartão de destino.');
      return;
    }
    setWorking(true);
    try {
      const res = await window.friendoApi.imports.previewFile({
        fileName,
        contentBase64,
        accountSlug,
      });
      setPreview(res);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao gerar prévia do arquivo.');
    } finally {
      setWorking(false);
    }
  }

  async function handlePreviewAiJson(e: React.FormEvent) {
    e.preventDefault();
    if (!jsonText.trim()) {
      fail('Cole o conteúdo JSON ou carregue um arquivo .json.');
      return;
    }
    setWorking(true);
    try {
      const res = await window.friendoApi.imports.previewAiJson({
        jsonText: jsonText.trim(),
        defaultAccountSlug: defaultAiAccountSlug || undefined,
      });
      setPreview(res);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao validar o JSON.');
    } finally {
      setWorking(false);
    }
  }

  async function handleCommit() {
    if (!preview) return;
    setWorking(true);
    try {
      const res =
        mode === 'file'
          ? await window.friendoApi.imports.commitFile({
              fileName,
              contentBase64,
              accountSlug,
            })
          : await window.friendoApi.imports.commitAiJson({
              jsonText: jsonText.trim(),
              defaultAccountSlug: defaultAiAccountSlug || undefined,
            });
      await reload();
      notify(
        `Importação concluída: ${plural(res.counts.inserted, 'novo lançamento', 'novos lançamentos')}, ${plural(res.counts.matched, 'casado', 'casados')} e ${plural(res.counts.duplicates, 'duplicado ignorado', 'duplicados ignorados')}.`,
      );
      setPreview(null);
      if (mode === 'ai_json') setJsonText('');
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Erro ao confirmar importação.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="stack">
      <Card
        title="Importar movimentações"
        icon="upload"
        aside={
          <Segmented
            label="Modo de importação"
            value={mode}
            onChange={(next) => {
              setMode(next);
              setPreview(null);
            }}
            options={[
              { id: 'file', label: 'Arquivo de extrato (OFX / CSV)' },
              { id: 'ai_json', label: 'Pacote da IA (JSON do Antigravity)' },
            ]}
          />
        }
      >
        {mode === 'file' ? (
          <form onSubmit={handlePreviewFile}>
            <div className="form-grid">
              <label>
                Arquivo OFX ou CSV do banco
                <input
                  type="file"
                  accept=".ofx,.csv,.txt"
                  onChange={handleFileSelect}
                />
              </label>

              <label>
                Conta ou cartão de destino
                <select
                  value={accountSlug}
                  onChange={(e) => {
                    setAccountSlug(e.target.value);
                    setPreview(null);
                  }}
                >
                  {activeAccounts.length === 0 ? (
                    <option value="">Cadastre uma conta primeiro</option>
                  ) : (
                    activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.slug}>
                        {acc.name} ({ACCOUNT_KIND_LABELS[acc.kind]})
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>

            <div className="actions">
              <button
                type="submit"
                className="primary"
                disabled={working || !contentBase64 || !accountSlug}
              >
                <Icon name="file" size={16} />
                {working ? 'Analisando...' : 'Ver prévia'}
              </button>
              {fileName && <span className="muted">Arquivo: {fileName}</span>}
            </div>
          </form>
        ) : (
          <form onSubmit={handlePreviewAiJson}>
            <div className="form-grid">
              <label>
                Carregar arquivo .json (opcional)
                <input
                  type="file"
                  accept=".json,.txt"
                  onChange={handleJsonFileSelect}
                />
              </label>

              <label>
                Conta padrão (se não vier no JSON)
                <select
                  value={defaultAiAccountSlug}
                  onChange={(e) => {
                    setDefaultAiAccountSlug(e.target.value);
                    setPreview(null);
                  }}
                >
                  <option value="">Usar a conta informada em cada item do JSON</option>
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.slug}>
                      {acc.name} ({ACCOUNT_KIND_LABELS[acc.kind]})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label>
              Pacote JSON gerado pelo Antigravity
              <textarea
                rows={8}
                placeholder='Cole aqui o JSON com um objeto ou lista de lançamentos (ex.: [{"account":"...","date":"2026-05-10","amount":-45.90,"description":"Padaria"}])'
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  setPreview(null);
                }}
              />
            </label>

            <div className="actions">
              <button type="submit" className="primary" disabled={working || !jsonText.trim()}>
                <Icon name="bot" size={16} />
                {working ? 'Validando...' : 'Ver prévia'}
              </button>
            </div>
          </form>
        )}
      </Card>

      {preview && (
        <Card
          title={`Prévia — ${preview.fileName || preview.accountName}`}
          icon="list"
          aside={
            <div className="actions">
              <button
                type="button"
                className="ghost small"
                disabled={working}
                onClick={() => setPreview(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="primary small"
                disabled={working || (preview.counts.inserted === 0 && preview.counts.matched === 0)}
                onClick={handleCommit}
              >
                <Icon name="check" size={14} />
                {working ? 'Importando...' : 'Confirmar importação'}
              </button>
            </div>
          }
        >
          {preview.alreadyImported && (
            <div className="callout">
              Este arquivo já foi importado anteriormente. Itens duplicados serão ignorados
              automaticamente.
            </div>
          )}

          {preview.warnings.map((w, idx) => (
            <div className="callout" key={idx}>
              {w}
            </div>
          ))}

          <div className="stat-row" style={{ marginBottom: 16 }}>
            <Stat label="Linhas lidas" value={String(preview.counts.rows)} />
            <Stat label="Novos" value={String(preview.counts.inserted)} tone="good" />
            <Stat label="Já existem" value={String(preview.counts.duplicates)} />
            <Stat label="Casados com existentes" value={String(preview.counts.matched)} />
          </div>

          {preview.preview.length === 0 ? (
            <Empty title="Nenhuma linha encontrada para importar" />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th style={{ textAlign: 'left' }}>Descrição</th>
                    <th style={{ textAlign: 'left' }}>Categoria</th>
                    <th>Ação</th>
                    <th>Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.preview.map((row, idx) => (
                    <tr key={`${row.date}-${idx}`}>
                      <td>{fullDate(row.date)}</td>
                      <td style={{ textAlign: 'left', whiteSpace: 'normal' }}>
                        {prettyName(row.merchant || row.description)}
                        {row.installmentsCount && row.installmentsCount > 1 && (
                          <span style={{ marginLeft: 6 }}>
                            <Tag tone="info">{row.installmentsCount}x</Tag>
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'left' }}>{row.categoryName ?? 'Sem categoria'}</td>
                      <td>
                        {row.action === 'novo' && <Tag tone="good">Novo</Tag>}
                        {row.action === 'duplicado' && <Tag>Já existe</Tag>}
                        {row.action === 'casado_manual' && <Tag tone="info">Casado</Tag>}
                      </td>
                      <td className={`money ${row.amountCents > 0 ? 'good' : ''}`}>
                        {signedMoney(row.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

export function ChecksTab() {
  const { data, go, showTransactions } = useApp();
  const activeAccounts = useMemo(
    () => data.summary.accounts.filter((a) => !a.archived),
    [data.summary.accounts],
  );

  return (
    <div className="stack">
      {data.mismatches.length === 0 ? (
        <div className="callout good">
          <strong>Conferência em dia:</strong> nenhuma divergência encontrada entre os extratos
          importados e os saldos calculados.
        </div>
      ) : (
        <Card title={`Diferenças de saldo (${data.mismatches.length})`} icon="alert">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Conta</th>
                  <th>Data conferida</th>
                  <th>Saldo no extrato</th>
                  <th>Saldo calculado</th>
                  <th>Diferença</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.mismatches.map((m, idx) => (
                  <tr key={`${m.accountSlug}-${m.date}-${idx}`}>
                    <th>{m.accountName}</th>
                    <td>{fullDate(m.date)}</td>
                    <td className="money">{money(m.expectedCents)}</td>
                    <td className="money">{money(m.computedCents)}</td>
                    <td className="money bad">{signedMoney(m.diffCents)}</td>
                    <td>
                      <button
                        type="button"
                        className="link"
                        onClick={() => showTransactions({ account: m.accountSlug })}
                      >
                        Conferir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card
        title="Cobertura de extratos por conta"
        icon="circle-check"
        aside={
          <button
            type="button"
            className="small"
            onClick={() => go('contas', 'importar')}
          >
            <Icon name="upload" size={14} />
            Importar extrato
          </button>
        }
      >
        {activeAccounts.length === 0 ? (
          <Empty title="Nenhuma conta ativa para conferir" />
        ) : (
          <div className="rows">
            {activeAccounts.map((acc) => (
              <div className="check-item" key={acc.id}>
                <Row
                  lead={<BankLogo slug={acc.institutionSlug} size="sm" />}
                  title={
                    <>
                      <span>{acc.name}</span>
                      <Tag>{ACCOUNT_KIND_LABELS[acc.kind]}</Tag>
                      {acc.stale ? (
                        <Tag tone="warning">Sem atualização recente</Tag>
                      ) : acc.lastImportDate ? (
                        <Tag tone="good">Extrato importado</Tag>
                      ) : (
                        <Tag>Controle manual</Tag>
                      )}
                    </>
                  }
                  note={`Último lançamento: ${fullDate(acc.lastTransactionDate)} · Último extrato: ${fullDate(acc.lastImportDate)}`}
                  value={
                    acc.kind === 'cartao_credito' && acc.creditCard
                      ? money(acc.creditCard.limitUsedCents)
                      : money(acc.balanceCents)
                  }
                  valueNote={acc.kind === 'cartao_credito' ? 'limite usado' : 'saldo atual'}
                >
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => showTransactions({ account: acc.slug })}
                  >
                    Ver lançamentos
                  </button>
                </Row>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

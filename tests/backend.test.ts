import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FriendoDatabase } from '../electron/db/database';
import type { CodexIntegrationInfo } from '../src/shared/types';
import { computeInvoiceMonth, currentMonthIso, shiftMonth, todayIso } from '../src/shared/format';

function makeDummyCodex(): CodexIntegrationInfo {
  return {
    cliCommand: 'friendo-cli',
    cliAvailableInPath: false,
    cliShimPath: '',
    apiUrl: 'http://127.0.0.1:3488',
    apiRunning: false,
    guideFileName: 'GUIA-IA.md',
    contextFileName: 'contexto.json',
    readyPrompt: '',
    accountsSummary: [],
  };
}

describe('FriendoDatabase — Backend Core & Financial Engine', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: FriendoDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'friendo-backend-test-'));
    dbPath = path.join(tmpDir, 'test.db');
    db = new FriendoDatabase(dbPath);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('initializes clean schema with zero accounts/goals/bills and generic Brazilian seed', () => {
    expect(db.getPath()).toBe(dbPath);
    expect(db.listAccounts('all', true)).toHaveLength(0);
    expect(db.listGoals('all')).toHaveLength(0);
    expect(db.listLoans('all')).toHaveLength(0);
    expect(db.listBills('all', currentMonthIso()).pending).toHaveLength(0);

    const categories = db.listCategories();
    expect(categories.length).toBeGreaterThan(20);
    expect(categories.some((c) => c.slug === 'mercado' && c.scope === 'pessoal')).toBe(true);
    expect(categories.some((c) => c.slug === 'receita-servicos' && c.scope === 'pj')).toBe(true);
    expect(categories.some((c) => c.slug === 'fechamento-parceria' && c.scope === 'pj')).toBe(true);
    expect(categories.some((c) => c.slug === 'retirada-prolabore')).toBe(true);

    const rules = db.listRules();
    expect(rules.length).toBeGreaterThan(30);
    expect(rules.some((r) => r.pattern === 'IFOOD' && r.source === 'seed')).toBe(true);
    expect(rules.some((r) => r.pattern === 'UBER' && r.source === 'seed')).toBe(true);

    const tables = db
      .getRawDb()
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));
    expect(tableNames.has('accounts')).toBe(true);
    expect(tableNames.has('transactions')).toBe(true);
    expect(tableNames.has('card_invoice_payments')).toBe(true);
  });

  it('manages profile defaults, updates, and atomic completeSetup with initialUsedLimitCents', () => {
    const initial = db.getProfile();
    expect(initial.theme).toBe('light');
    expect(initial.defaultScope).toBe('pessoal');
    expect(initial.enableBusiness).toBe(true);
    expect(initial.setupCompleted).toBe(false);
    expect(initial.localApiPort).toBe(3488);

    const updated = db.updateProfile({
      userName: 'Maria Silva',
      cpf: '111.222.333-44',
      cnpj: '12.345.678/0001-99',
      ownNameAliases: ['MARIA S OLIVEIRA'],
    });
    expect(updated.cpf).toBe('11122233344');
    expect(updated.cnpj).toBe('12345678000199');
    expect(updated.ownNameAliases).toEqual(['MARIA S OLIVEIRA']);

    const setupResult = db.completeSetup({
      profile: {
        userName: 'Carlos Souza',
        companyName: 'Studio Modelo Tech LTDA',
        cpf: '222.333.444-55',
        cnpj: '98.765.432/0001-10',
        enableBusiness: true,
      },
      accounts: [
        {
          name: 'Conta Pessoal Principal',
          institutionSlug: 'nubank',
          kind: 'conta_corrente',
          owner: 'pessoal',
          openingBalanceCents: 250000,
        },
        {
          name: 'Conta PJ Principal',
          institutionSlug: 'inter',
          kind: 'conta_corrente',
          owner: 'pj',
          openingBalanceCents: 500000,
        },
        {
          name: 'Vale Alimentação',
          institutionSlug: 'alelo',
          kind: 'beneficios',
          owner: 'pessoal',
          openingBalanceCents: 80000,
        },
      ],
      creditCards: [
        {
          name: 'Cartão Nubank',
          institutionSlug: 'nubank',
          kind: 'cartao_credito',
          owner: 'pessoal',
          creditLimitCents: 400000,
          closingDay: 25,
          dueDay: 5,
          cardBrand: 'mastercard',
          lastFour: '4321',
          initialUsedLimitCents: 120000,
        },
      ],
    });

    expect(setupResult.profile.setupCompleted).toBe(true);
    expect(setupResult.profile.cpf).toBe('22233344455');
    expect(setupResult.createdAccounts).toHaveLength(4);

    const card = setupResult.createdAccounts.find((a) => a.kind === 'cartao_credito')!;
    expect(card.creditCard?.limitTotalCents).toBe(400000);
    expect(card.creditCard?.limitUsedCents).toBe(120000);
    expect(card.creditCard?.limitAvailableCents).toBe(280000);
    expect(card.creditCard?.bestPurchaseDay).toBe(25);

    // Opening card balance does NOT pollute cash balances or month expenses
    const dash = db.getDashboardData({
      scope: 'pessoal',
      month: currentMonthIso(),
      codex: makeDummyCodex(),
    });
    expect(dash.summary.personalCashCents).toBe(250000);
    expect(dash.summary.businessCashCents).toBe(500000);
    expect(dash.summary.cashBalanceCents).toBe(250000);
    expect(dash.summary.benefitsBalanceCents).toBe(80000);
    expect(dash.summary.hasBenefitsAccount).toBe(true);
    expect(dash.summary.monthExpenseCents).toBe(0);
    expect(dash.summary.creditLimitUsedCents).toBe(120000);
    expect(dash.summary.creditLimitAvailableCents).toBe(280000);
  });

  it('enforces PF/PJ separation, Retirada/Pró-labore DRE math, and internal transfer cancellation', () => {
    const month = '2026-05';
    const pfBank = db.createAccount({
      name: 'Itaú Pessoal',
      institutionSlug: 'itau',
      kind: 'conta_corrente',
      owner: 'pessoal',
      openingBalanceCents: 100000, // R$ 1.000
    });
    const pfReserve = db.createAccount({
      name: 'Poupança Pessoal',
      institutionSlug: 'itau',
      kind: 'poupanca',
      owner: 'pessoal',
      openingBalanceCents: 50000, // R$ 500
    });
    const pjBank = db.createAccount({
      name: 'Stone PJ',
      institutionSlug: 'stone',
      kind: 'conta_corrente',
      owner: 'pj',
      openingBalanceCents: 200000, // R$ 2.000
    });
    const benefits = db.createAccount({
      name: 'iFood Benefícios',
      institutionSlug: 'ifood-beneficios',
      kind: 'beneficios',
      owner: 'pessoal',
      openingBalanceCents: 60000, // R$ 600 (restricted!)
    });

    // PJ Revenue: R$ 10.000
    db.createTransaction({
      account: pjBank.slug,
      amountCents: 1000000,
      date: `${month}-05`,
      type: 'receita',
      category: 'receita-servicos',
      description: 'Serviços prestados #101',
    });
    // PJ Operating Expense: R$ 2.500
    db.createTransaction({
      account: pjBank.slug,
      amountCents: -250000,
      date: `${month}-08`,
      type: 'despesa',
      category: 'pecas-insumos',
      description: 'Compra de peças',
    });
    // Paired Retirada / Pró-labore PJ -> PF: R$ 4.000
    const retirada = db.createTransaction({
      account: pjBank.slug,
      destinationAccount: pfBank.slug,
      amountCents: 400000,
      date: `${month}-10`,
      type: 'retirada_prolabore',
      description: 'Pró-labore Maio',
    });
    expect(retirada.createdCount).toBe(2);
    expect(retirada.transaction.transferPeerId).not.toBeNull();

    // Paired Internal Transfer PF -> PF Reserve: R$ 500
    const transfer = db.createTransaction({
      account: pfBank.slug,
      destinationAccount: pfReserve.slug,
      amountCents: 50000,
      date: `${month}-12`,
      type: 'transferencia_interna',
    });
    expect(transfer.createdCount).toBe(2);

    // PF Expense: R$ 1.500
    db.createTransaction({
      account: pfBank.slug,
      amountCents: -150000,
      date: `${month}-15`,
      type: 'despesa',
      category: 'aluguel',
      description: 'Aluguel mensal',
    });

    // Check PJ scope DRE
    const dashPj = db.getDashboardData({
      scope: 'pj',
      month,
      codex: makeDummyCodex(),
    });
    expect(dashPj.businessOverview.revenueMonthCents).toBe(1000000);
    expect(dashPj.businessOverview.expensesMonthCents).toBe(250000);
    expect(dashPj.businessOverview.operatingProfitCents).toBe(750000);
    expect(dashPj.businessOverview.withdrawalsMonthCents).toBe(400000);
    expect(dashPj.businessOverview.retainedCashMonthCents).toBe(350000);
    // PJ cash = 2000 + 10000 - 2500 - 4000 = 5500
    expect(dashPj.summary.businessCashCents).toBe(550000);
    expect(dashPj.summary.cashBalanceCents).toBe(550000);
    expect(dashPj.summary.monthIncomeCents).toBe(1000000);
    expect(dashPj.summary.monthExpenseCents).toBe(250000);
    expect(dashPj.summary.monthWithdrawalsCents).toBe(400000);
    expect(dashPj.summary.monthNetCents).toBe(350000);

    // Check PF scope
    const dashPf = db.getDashboardData({
      scope: 'pessoal',
      month,
      codex: makeDummyCodex(),
    });
    // PF income includes Pró-labore (+4000), excludes internal transfer
    expect(dashPf.summary.monthIncomeCents).toBe(400000);
    expect(dashPf.summary.monthExpenseCents).toBe(150000);
    expect(dashPf.summary.monthNetCents).toBe(250000);
    // PF cash = (1000 + 4000 - 500 - 1500) + (500 + 500) = 3000 + 1000 = 4000 (benefits excluded!)
    expect(dashPf.summary.personalCashCents).toBe(400000);
    expect(dashPf.summary.benefitsBalanceCents).toBe(60000);
    expect(benefits.restricted).toBe(true);

    // Check ALL scope: Pró-labore cancels out so income is NOT 14.000, while monthWithdrawalsCents reports PJ withdrawals!
    const dashAll = db.getDashboardData({
      scope: 'all',
      month,
      codex: makeDummyCodex(),
    });
    expect(dashAll.summary.monthIncomeCents).toBe(1000000);
    expect(dashAll.summary.monthExpenseCents).toBe(400000); // 2500 PJ + 1500 PF
    expect(dashAll.summary.monthWithdrawalsCents).toBe(400000);
    expect(dashAll.summary.monthNetCents).toBe(600000);
    expect(dashAll.summary.cashBalanceCents).toBe(950000); // 5500 PJ + 4000 PF

    // Account with transactions cannot be removed
    const delAttempt = db.removeAccount(pfBank.id);
    expect(delAttempt.ok).toBe(false);
    expect(delAttempt.error).toContain('Arquive');

    // Empty account can be removed
    const emptyAcc = db.createAccount({
      name: 'Conta Temporária',
      institutionSlug: 'outro',
      kind: 'carteira_digital',
      owner: 'pessoal',
    });
    expect(db.removeAccount(emptyAcc.id).ok).toBe(true);
  });

  it('handles credit card cycles, Nx installments, partial/full invoice payments without double-counting', () => {
    const bank = db.createAccount({
      name: 'Nubank Conta',
      institutionSlug: 'nubank',
      kind: 'conta_corrente',
      owner: 'pessoal',
      openingBalanceCents: 300000, // R$ 3.000
    });
    const card = db.createAccount({
      name: 'Nubank Crédito',
      institutionSlug: 'nubank',
      kind: 'cartao_credito',
      owner: 'pessoal',
      creditLimitCents: 200000, // R$ 2.000
      closingDay: 25,
      dueDay: 5,
      cardBrand: 'mastercard',
      lastFour: '8899',
      paymentAccountId: bank.id,
    });

    // Purchase on 2026-05-10 (before closing day 25) -> enters 2026-06 due invoice
    expect(computeInvoiceMonth('2026-05-10', 25, 5)).toBe('2026-06');
    // Purchase on 2026-05-25 (best purchase day >= 25) -> enters 2026-07 due invoice
    expect(computeInvoiceMonth('2026-05-25', 25, 5)).toBe('2026-07');

    // 3x purchase of R$ 1.000,00 (remainder cent on 1st installment: 333.34 + 333.33 + 333.33)
    const inst = db.createTransaction({
      account: card.slug,
      amountCents: -100000,
      date: '2026-05-10',
      category: 'compras-online',
      description: 'Notebook Acessório',
      installmentsCount: 3,
      externalRef: 'buy-nb-001',
    });

    expect(inst.status).toBe('criado');
    expect(inst.createdCount).toBe(3);
    expect(inst.installmentsCreated).toHaveLength(3);
    expect(inst.installmentsCreated!.map((t) => t.amountCents)).toEqual([-33334, -33333, -33333]);
    expect(inst.installmentsCreated!.map((t) => t.invoiceMonth)).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
    ]);

    // Idempotent duplicate check on same externalRef
    const dupInst = db.createTransaction({
      account: card.slug,
      amountCents: -100000,
      date: '2026-05-10',
      description: 'Notebook Acessório',
      installmentsCount: 3,
      externalRef: 'buy-nb-001',
    });
    expect(dupInst.status).toBe('duplicado');
    expect(dupInst.createdCount).toBe(0);

    // Refund of R$ 33,34 on 2026-06 cycle -> 2026-06 total becomes R$ 300,00
    db.createTransaction({
      account: card.slug,
      amountCents: 3334,
      date: '2026-05-12',
      type: 'estorno',
      description: 'Estorno parcial loja',
      invoiceMonth: '2026-06',
    });

    // As of 2026-05-28: 2026-06 is CLOSED (closed 2026-05-25), 2026-07 is CURRENT, 2026-08 is UPCOMING
    const summaryBeforePay = db.listCreditCards('pessoal', '2026-05-28')[0];
    expect(summaryBeforePay.limitUsedCents).toBe(96666); // 30000 + 33333 + 33333
    expect(summaryBeforePay.limitAvailableCents).toBe(200000 - 96666);
    expect(summaryBeforePay.closedUnpaidInvoices).toHaveLength(1);
    expect(summaryBeforePay.closedUnpaidInvoices[0].month).toBe('2026-06');
    expect(summaryBeforePay.closedUnpaidInvoices[0].status).toBe('fechada');
    expect(summaryBeforePay.closedUnpaidInvoices[0].totalCents).toBe(30000);
    expect(summaryBeforePay.currentInvoice.month).toBe('2026-07');
    expect(summaryBeforePay.currentInvoice.status).toBe('aberta');
    expect(summaryBeforePay.upcomingInvoices).toHaveLength(1);
    expect(summaryBeforePay.upcomingInvoices[0].month).toBe('2026-08');
    expect(summaryBeforePay.upcomingInvoices[0].status).toBe('futura');

    // Partial payment of R$ 100,00 on 2026-06 invoice
    const pay1 = db.payCardInvoice({
      cardAccount: card.id,
      paymentAccount: bank.id,
      invoiceMonth: '2026-06',
      amountCents: 10000,
      date: '2026-06-02',
      externalRef: 'pay-2026-06-part1',
    });
    expect(pay1.status).toBe('criado');
    expect(pay1.invoice.paidCents).toBe(10000);
    expect(pay1.invoice.remainingCents).toBe(20000);
    expect(pay1.invoice.status).toBe('parcial');

    // Idempotent retry on same externalRef
    const pay1Dup = db.payCardInvoice({
      cardAccount: card.id,
      paymentAccount: bank.id,
      invoiceMonth: '2026-06',
      amountCents: 10000,
      date: '2026-06-02',
      externalRef: 'pay-2026-06-part1',
    });
    expect(pay1Dup.status).toBe('duplicado');
    expect(pay1Dup.paymentId).toBe(pay1.paymentId);

    // Remaining payment of R$ 200,00 on 2026-06 invoice
    const pay2 = db.payCardInvoice({
      cardAccount: card.id,
      paymentAccount: bank.id,
      invoiceMonth: '2026-06',
      amountCents: 20000,
      date: '2026-06-05',
      externalRef: 'pay-2026-06-part2',
    });
    expect(pay2.status).toBe('criado');
    expect(pay2.invoice.paidCents).toBe(30000);
    expect(pay2.invoice.remainingCents).toBe(0);
    expect(pay2.invoice.status).toBe('paga');

    // Limit immediately freed by R$ 300,00!
    const summaryAfterPay = db.listCreditCards('pessoal', '2026-05-28')[0];
    expect(summaryAfterPay.limitUsedCents).toBe(66666);
    expect(summaryAfterPay.limitAvailableCents).toBe(200000 - 66666);
    expect(summaryAfterPay.closedUnpaidInvoices).toHaveLength(0);
    expect(summaryAfterPay.pastInvoices).toHaveLength(1);

    // Bank balance decreased by R$ 300,00, AND June expenses ONLY count June installment (33333), NEVER the 30000 invoice payment!
    const bankAfter = db.getAccount(bank.id)!;
    expect(bankAfter.balanceCents).toBe(270000);

    const juneDash = db.getDashboardData({
      scope: 'pessoal',
      month: '2026-06',
      codex: makeDummyCodex(),
    });
    expect(juneDash.summary.monthExpenseCents).toBe(33333);
    expect(juneDash.summary.personalCashCents).toBe(270000);

    // Invoice details lists items in that cycle
    const details = db.getInvoiceDetails(card.id, '2026-06');
    expect(details.transactions).toHaveLength(2); // installment 1 + refund
    expect(details.invoice.remainingCents).toBe(0);
  });

  it('auto-categorizes via seed/learned rules, detects own-identity transfers, and updates review queue', () => {
    db.updateProfile({
      userName: 'Ana Pereira',
      companyName: 'Ana Tech Servicos',
      cpf: '33344455566',
      cnpj: '11222333000144',
    });
    const pf = db.createAccount({
      name: 'Inter PF',
      institutionSlug: 'inter',
      kind: 'conta_corrente',
      owner: 'pessoal',
    });
    const pj = db.createAccount({
      name: 'Inter PJ',
      institutionSlug: 'inter',
      kind: 'conta_corrente',
      owner: 'pj',
    });

    // Seed rule match (iFood -> restaurantes)
    const txIfood = db.createTransaction({
      account: pf.slug,
      amountCents: -5490,
      date: '2026-05-03',
      description: 'IFOOD *RESTAURANTE CENTRAL',
    });
    expect(txIfood.transaction.category?.slug).toBe('restaurantes');
    expect(txIfood.transaction.status).toBe('confirmado');

    // Own-identity detection PJ -> PF (CPF/name of owner) => retirada_prolabore!
    const txOwnOut = db.createTransaction({
      account: pj.slug,
      amountCents: -200000,
      date: '2026-05-05',
      description: 'PIX ENVIADO ANA PEREIRA 33344455566',
    });
    expect(txOwnOut.transaction.type).toBe('retirada_prolabore');

    const txOwnIn = db.createTransaction({
      account: pf.slug,
      amountCents: 200000,
      date: '2026-05-05',
      description: 'PIX RECEBIDO ANA TECH SERVICOS 11222333000144',
    });
    expect(txOwnIn.transaction.type).toBe('retirada_prolabore');

    // Reconcile pairs the two unlinked legs!
    const rec = db.reconcile();
    expect(rec.transfersPaired).toBe(1);
    expect(db.getTransaction(txOwnOut.transaction.id)!.transferPeerId).toBe(txOwnIn.transaction.id);

    // Unknown merchant goes to review queue; learning rule categorizes similar transactions
    const u1 = db.createTransaction({
      account: pf.slug,
      amountCents: -4200,
      date: '2026-05-07',
      merchant: 'CAFETERIA AURORA',
      description: 'CAFETERIA AURORA LTDA',
    });
    const u2 = db.createTransaction({
      account: pf.slug,
      amountCents: -3800,
      date: '2026-05-09',
      merchant: 'CAFETERIA AURORA',
      description: 'CAFETERIA AURORA CENTRO',
    });
    expect(db.reviewQueue('pessoal').total).toBe(2);

    const upd = db.updateTransaction(u1.transaction.id, {
      category: 'restaurantes',
      learn: true,
      applyToSimilar: true,
    });
    expect(upd.learnedRule?.pattern).toBe('CAFETERIA AURORA');
    expect(upd.appliedTo).toBe(1);
    expect(db.reviewQueue('pessoal').total).toBe(0);
    expect(db.getTransaction(u2.transaction.id)?.category?.slug).toBe('restaurantes');
  });

  it('imports OFX, Brazilian CSV, Credit Card CSV, and AI JSON with dedup and ±2 day manual matching', () => {
    const pjBank = db.createAccount({
      name: 'Banco PJ',
      institutionSlug: 'cora',
      kind: 'conta_corrente',
      owner: 'pj',
      openingBalanceCents: 100000,
    });
    const card = db.createAccount({
      name: 'Cartão Inter',
      institutionSlug: 'inter',
      kind: 'cartao_credito',
      owner: 'pessoal',
      creditLimitCents: 300000,
      closingDay: 20,
      dueDay: 1,
    });

    // Pre-existing AI & manual transactions on PJ account (should match statement within ±2 days, NOT duplicate!)
    db.createTransaction({
      account: pjBank.slug,
      amountCents: 35000,
      date: '2026-05-10',
      type: 'receita',
      merchant: 'Cliente ABC',
      description: 'Serviço #77 - Cliente ABC',
      origin: 'codex',
      externalRef: 'ai:serv:77',
    });

    db.createTransaction({
      account: pjBank.slug,
      amountCents: -8990,
      date: '2026-05-11',
      merchant: 'Drogasil',
      description: 'Compra farmácia',
      origin: 'manual',
    });

    const ofxContent = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20260511100000[-3:BRT]
<TRNAMT>350.00
<FITID>FIT-001
<NAME>PIX RECEBIDO CLIENTE ABC
<MEMO>Transferência PIX
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260512143000[-3:BRT]
<TRNAMT>-89.90
<FITID>FIT-002
<NAME>DROGASIL 123
<MEMO>Compra débito
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260514090000[-3:BRT]
<TRNAMT>-120.00
<FITID>FIT-003
<NAME>POSTO SHELL BR
<MEMO>Combustível
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>1140.10
<DTASOF>20260515
</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

    const ofxBase64 = Buffer.from(ofxContent, 'latin1').toString('base64');

    // Dry-run preview must not insert anything
    const preview = db.previewImportFile({
      fileName: 'extrato-maio.ofx',
      contentBase64: ofxBase64,
      accountSlug: pjBank.slug,
    });
    expect(preview.committed).toBe(false);
    expect(preview.format).toBe('ofx');
    expect(preview.counts.rows).toBe(3);
    expect(preview.counts.matched).toBe(2); // AI + manual matched within ±2 days!
    expect(preview.counts.inserted).toBe(1); // Only Posto Shell is new!
    expect(db.listTransactions({ account: pjBank.slug }).total).toBe(2);

    // Commit import
    const committed = db.commitImportFile({
      fileName: 'extrato-maio.ofx',
      contentBase64: ofxBase64,
      accountSlug: pjBank.slug,
    });
    expect(committed.committed).toBe(true);
    expect(committed.counts.inserted).toBe(1);
    expect(committed.counts.matched).toBe(2);
    expect(db.listTransactions({ account: pjBank.slug }).total).toBe(3);

    // Verify AI tx was preserved and marked statementMatched
    const matchedTx = db
      .listTransactions({ account: pjBank.slug })
      .items.find((t) => t.amountCents === 35000)!;
    expect(matchedTx).toBeDefined();
    expect(matchedTx.statementMatched).toBe(true);
    expect(matchedTx.locked).toBe(true);

    // Re-importing the exact same OFX file yields 0 inserts and alreadyImported=true
    const reimport = db.commitImportFile({
      fileName: 'extrato-maio.ofx',
      contentBase64: ofxBase64,
      accountSlug: pjBank.slug,
    });
    expect(reimport.alreadyImported).toBe(true);
    expect(reimport.counts.inserted).toBe(0);
    expect(reimport.counts.duplicates).toBe(3);

    // Check statement balance matches (1000 + 350 - 89.90 - 120 = 1140.10 -> 0 mismatch!)
    const dashOk = db.getDashboardData({
      scope: 'pj',
      month: '2026-05',
      codex: makeDummyCodex(),
    });
    expect(dashOk.mismatches).toHaveLength(0);

    // Brazilian credit card CSV (positive purchases + negative "Pagamento recebido" skipped)
    const cardCsv = `date,title,amount
2026-05-05,Uber *Trip,24.50
2026-05-06,Netflix.Com,55.90
2026-05-07,Pagamento recebido,-500.00`;
    const csvRes = db.commitImportFile({
      fileName: 'fatura-maio.csv',
      contentBase64: Buffer.from(cardCsv, 'utf8').toString('base64'),
      accountSlug: card.slug,
    });
    expect(csvRes.format).toBe('csv');
    expect(csvRes.counts.inserted).toBe(2);
    expect(csvRes.warnings.some((w) => w.includes('pagamento de fatura'))).toBe(true);

    // AI JSON batch import (with markdown fences + credit card installments)
    const aiJson = '```json\n' +
      JSON.stringify({
        account: card.slug,
        transactions: [
          {
            date: '2026-05-15',
            amount: 600,
            type: 'despesa',
            description: 'Monitor 27 pol',
            category: 'compras-online',
            installmentsCount: 3,
            externalRef: 'ai-mon-01',
          },
        ],
      }) +
      '\n```';
    const aiPreview = db.previewImportAiJson({ jsonText: aiJson });
    expect(aiPreview.format).toBe('ai_json');
    expect(aiPreview.counts.inserted).toBe(3);
    const aiCommit = db.commitImportAiJson({ jsonText: aiJson });
    expect(aiCommit.committed).toBe(true);
    expect(aiCommit.counts.inserted).toBe(3);
    expect(db.listTransactions({ account: card.slug, onlyInstallments: true }).total).toBe(3);
  });

  it('runs cash 30-day and credit card Nx purchase simulations accurately', () => {
    const today = todayIso();
    const curMonth = today.slice(0, 7);
    const bank = db.createAccount({
      name: 'Conta Corrente',
      institutionSlug: 'bb',
      kind: 'conta_corrente',
      owner: 'pessoal',
      openingBalanceCents: 150000, // R$ 1.500
    });
    const card = db.createAccount({
      name: 'Cartão BB',
      institutionSlug: 'bb',
      kind: 'cartao_credito',
      owner: 'pessoal',
      creditLimitCents: 100000, // R$ 1.000
      closingDay: 20,
      dueDay: 5,
      paymentAccountId: bank.id,
    });

    // Add a recurring bill due soon so cash simulation accounts for it
    const dueDaySoon = Math.min(28, Number(today.slice(8, 10)) + 2);
    db.createBill({
      name: 'Internet Fibra',
      owner: 'pessoal',
      category: 'internet-celular',
      account: bank.id,
      amountCents: 50000, // R$ 500
      dueDay: dueDaySoon,
    });

    // Cash simulation 1: R$ 800 fits (1500 - 500 - 800 = 200 >= 0)
    const cashOk = db.runPurchaseSimulation({
      scope: 'pessoal',
      mode: 'cash',
      amountCents: 80000,
      date: today,
      accountId: bank.id,
    });
    expect(cashOk.canAfford).toBe(true);
    expect(cashOk.cashCheck?.goesNegative).toBe(false);
    expect(cashOk.cashCheck?.series.length).toBeGreaterThanOrEqual(30);

    // Cash simulation 2: R$ 1.200 makes balance negative after bill!
    const cashFail = db.runPurchaseSimulation({
      scope: 'pessoal',
      mode: 'cash',
      amountCents: 120000,
      date: today,
      accountId: bank.id,
    });
    expect(cashFail.canAfford).toBe(false);
    expect(cashFail.cashCheck?.goesNegative).toBe(true);
    expect(cashFail.cashCheck?.firstNegativeDate).not.toBeNull();

    // Credit card simulation: add existing purchase of R$ 400 first (available = R$ 600)
    db.createTransaction({
      account: card.id,
      amountCents: -40000,
      date: today,
      category: 'mercado',
      description: 'Compra mercado',
    });

    // 4x of R$ 500 fits remaining R$ 600 limit!
    const credOk = db.runPurchaseSimulation({
      scope: 'pessoal',
      mode: 'credit',
      amountCents: 50000,
      date: today,
      accountId: card.id,
      installmentsCount: 4,
    });
    expect(credOk.canAfford).toBe(true);
    expect(credOk.creditCheck?.fitsLimit).toBe(true);
    expect(credOk.creditCheck?.limitAvailableBeforeCents).toBe(60000);
    expect(credOk.creditCheck?.limitAvailableAfterCents).toBe(10000);
    expect(credOk.creditCheck?.affectedInvoices).toHaveLength(4);
    expect(credOk.creditCheck?.affectedInvoices[0].beforeCents).toBe(40000);
    expect(credOk.creditCheck?.affectedInvoices[0].addedCents).toBe(12500);
    expect(credOk.creditCheck?.affectedInvoices[0].afterCents).toBe(52500);

    // R$ 700 exceeds remaining R$ 600 limit!
    const credFail = db.runPurchaseSimulation({
      scope: 'pessoal',
      mode: 'credit',
      amountCents: 70000,
      date: today,
      accountId: card.id,
      installmentsCount: 2,
    });
    expect(credFail.canAfford).toBe(false);
    expect(credFail.creditCheck?.fitsLimit).toBe(false);
    expect(credFail.creditCheck?.limitAvailableAfterCents).toBe(-10000);

    // Also exercise budgets, goals, loans, bills, insights, and CSV export
    db.upsertBudget({
      owner: 'pessoal',
      month: curMonth,
      category: 'mercado',
      limitCents: 30000,
      applyDefault: true,
    });
    const goal = db.createGoal({
      name: 'Reserva de Emergência',
      owner: 'pessoal',
      kind: 'reserva',
      targetCents: 1000000,
      savedCents: 200000,
      deadline: `${shiftMonth(curMonth, 10)}-01`,
    });
    const goalUpd = db.updateGoal(goal.id, { addSavedCents: 50000 });
    expect(goalUpd.savedCents).toBe(250000);
    expect(goalUpd.progressPct).toBe(25);

    const loan = db.createLoan({
      name: 'Financiamento Equipamento',
      lender: 'Banco Exemplo',
      owner: 'pessoal',
      principalCents: 200000,
      totalCents: 240000,
      monthlyCents: 20000,
      months: 12,
      paidMonths: 2,
      firstDueDate: `${curMonth}-10`,
    });
    expect(loan.remainingCents).toBe(200000);
    const settledLoan = db.updateLoan(loan.id, { settled: true });
    expect(settledLoan.settled).toBe(true);
    expect(settledLoan.remainingCents).toBe(0);

    const dash = db.getDashboardData({
      scope: 'pessoal',
      month: curMonth,
      codex: makeDummyCodex(),
    });
    expect(dash.budgets.items[0].alert).toBe('estourado');
    expect(dash.insights.length).toBeGreaterThan(0);
    const firstInsight = dash.insights[0];
    db.dismissInsight(firstInsight.id, 'ignorado');
    const dashAfterDismiss = db.getDashboardData({
      scope: 'pessoal',
      month: curMonth,
      codex: makeDummyCodex(),
    });
    expect(dashAfterDismiss.insights.some((i) => i.id === firstInsight.id)).toBe(false);

    const csv = db.exportCsv({ scope: 'pessoal' });
    expect(csv.startsWith('\uFEFFData;Hora;Conta;')).toBe(true);
    expect(csv).toContain('Compra mercado');
  });

  it('preserves multiple same-day, same-amount distinct externalRef entries without false deduplication', () => {
    const pjBank = db.createAccount({
      name: 'Conta PJ Principal',
      institutionSlug: 'inter',
      kind: 'conta_corrente',
      owner: 'pj',
      openingBalanceCents: 0,
    });

    // Two legitimate same-day, same-value paid services from the same client with distinct externalRefs
    const s1 = db.createTransaction({
      account: pjBank.slug,
      amountCents: 18000,
      date: '2026-05-15',
      type: 'receita',
      category: 'receita-servicos',
      merchant: 'Cliente Recorrente',
      description: 'Prestação de serviço — Cliente Recorrente',
      origin: 'codex',
      externalRef: 'serv:201',
    });
    const s2 = db.createTransaction({
      account: pjBank.slug,
      amountCents: 18000,
      date: '2026-05-15',
      type: 'receita',
      category: 'receita-servicos',
      merchant: 'Cliente Recorrente',
      description: 'Prestação de serviço — Cliente Recorrente',
      origin: 'codex',
      externalRef: 'serv:202',
    });

    expect(s1.status).toBe('criado');
    expect(s1.createdCount).toBe(1);
    expect(s2.status).toBe('criado');
    expect(s2.createdCount).toBe(1);
    expect(s2.transaction.id).not.toBe(s1.transaction.id);

    // Exact duplicate externalRef is still blocked idempotently
    const s2Dup = db.createTransaction({
      account: pjBank.slug,
      amountCents: 18000,
      date: '2026-05-15',
      type: 'receita',
      category: 'receita-servicos',
      merchant: 'Cliente Recorrente',
      description: 'Prestação de serviço — Cliente Recorrente',
      origin: 'codex',
      externalRef: 'serv:202',
    });
    expect(s2Dup.status).toBe('duplicado');
    expect(s2Dup.createdCount).toBe(0);

    // Distinct externalRefs on expenses also do not collapse
    const c1 = db.createTransaction({
      account: pjBank.slug,
      amountCents: -5000,
      date: '2026-05-15',
      type: 'despesa',
      category: 'pecas-insumos',
      merchant: 'Fornecedor Materiais',
      description: 'Compra cabo HDMI',
      origin: 'codex',
      externalRef: 'codex-buy-1',
    });
    const c2 = db.createTransaction({
      account: pjBank.slug,
      amountCents: -5000,
      date: '2026-05-15',
      type: 'despesa',
      category: 'pecas-insumos',
      merchant: 'Fornecedor Materiais',
      description: 'Compra cabo HDMI',
      origin: 'codex',
      externalRef: 'codex-buy-2',
    });
    expect(c1.status).toBe('criado');
    expect(c2.status).toBe('criado');

    // Balance & revenue reflect both service entries (36000 - 10000 = 26000)
    expect(db.getAccount(pjBank.id)?.balanceCents).toBe(26000);
    const dash = db.getDashboardData({
      scope: 'pj',
      month: '2026-05',
      codex: makeDummyCodex(),
    });
    expect(dash.businessOverview.revenueMonthCents).toBe(36000);
  });

  it('creates consistent SQLite backups and validates backup files safely', () => {
    db.updateProfile({ userName: 'Titular Teste', setupCompleted: true });
    const acc = db.createAccount({
      name: 'Caixa Backup',
      institutionSlug: 'caixa-fisico',
      kind: 'dinheiro',
      owner: 'pessoal',
      openingBalanceCents: 75000,
    });
    db.createTransaction({
      account: acc.slug,
      amountCents: -15000,
      date: '2026-05-01',
      category: 'mercado',
      description: 'Feira semanal',
    });

    const backupFile = path.join(tmpDir, 'backups', 'snapshot.db');
    db.backupTo(backupFile);

    expect(FriendoDatabase.isValidBackupFile(backupFile)).toBe(true);

    // Invalid / corrupted file must return false
    const junkFile = path.join(tmpDir, 'not-a-db.db');
    fs.writeFileSync(junkFile, 'not a sqlite database at all');
    expect(FriendoDatabase.isValidBackupFile(junkFile)).toBe(false);
    expect(FriendoDatabase.isValidBackupFile(path.join(tmpDir, 'missing.db'))).toBe(false);

    // Reopen backup and confirm exact data integrity
    const restored = new FriendoDatabase(backupFile);
    try {
      expect(restored.getProfile().userName).toBe('Titular Teste');
      const restoredAcc = restored.getAccount('caixa-backup');
      expect(restoredAcc?.balanceCents).toBe(60000);
      expect(restored.listTransactions().total).toBe(1);
    } finally {
      restored.close();
    }
  });
});

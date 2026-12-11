import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FriendoDatabase } from '../electron/db/database';
import {
  AppUpdaterController,
  extractReleaseNotes,
  formatUpdateError,
} from '../electron/integrations/auto-updater';
import { LocalApiServer, regenerateApiToken } from '../electron/integrations/local-api';
import {
  CODEX_CONTEXT_FILENAME,
  CODEX_GUIDE_FILENAME,
  ensureCliShim,
  syncCodexFiles,
} from '../electron/integrations/codex-prompt';
import { runCli } from '../electron/cli';
import { formatTransactionSaveMessage } from '../src/shared/format';
import type { UpdateState } from '../src/shared/types';

describe('Local API, CLI, Prompt Antigravity e Auto-Updater', () => {
  let tmpDir = '';
  let dbPath = '';
  let db: FriendoDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'friendo-sync-codex-test-'));
    dbPath = path.join(tmpDir, 'financas.db');
    db = new FriendoDatabase(dbPath);
    db.updateProfile({
      userName: 'Maria Teste',
      companyName: 'Studio Modelo Tech Ltda',
      enableBusiness: true,
      setupCompleted: true,
    });
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // ignora
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignora
    }
  });

  it('expõe API HTTP local somente em 127.0.0.1 com autenticação Bearer e endpoints funcionais', async () => {
    const bank = db.createAccount({
      name: 'Nubank Pessoal',
      institutionSlug: 'nubank',
      kind: 'conta_corrente',
      owner: 'pessoal',
      openingBalanceCents: 300000,
    });
    const card = db.createAccount({
      name: 'Cartão Nubank',
      institutionSlug: 'nubank',
      kind: 'cartao_credito',
      owner: 'pessoal',
      creditLimitCents: 500000,
      closingDay: 5,
      dueDay: 12,
      cardBrand: 'mastercard',
      lastFour: '4321',
      paymentAccountId: bank.id,
    });

    const api = new LocalApiServer();
    const status = await api.start({ db, userDataDir: tmpDir, port: 0 });
    expect(status.running).toBe(true);
    expect(status.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    try {
      const healthRes = await fetch(`${status.url}/api/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as { ok: boolean };
      expect(healthJson.ok).toBe(true);

      const unauthRes = await fetch(`${status.url}/api/context`);
      expect(unauthRes.status).toBe(401);

      const wrongRes = await fetch(`${status.url}/api/context`, {
        headers: { Authorization: 'Bearer token-invalido' },
      });
      expect(wrongRes.status).toBe(401);

      const authHeaders = {
        Authorization: `Bearer ${status.token}`,
        'Content-Type': 'application/json',
      };

      const ctxRes = await fetch(`${status.url}/api/context`, { headers: authHeaders });
      expect(ctxRes.status).toBe(200);
      const ctxJson = (await ctxRes.json()) as { ok: boolean; accounts: unknown[]; creditCards: unknown[] };
      expect(ctxJson.ok).toBe(true);
      expect(ctxJson.accounts.length).toBe(2);
      expect(ctxJson.creditCards.length).toBe(1);

      const createRes = await fetch(`${status.url}/api/transactions`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          account: card.slug,
          amountCents: -60000,
          date: '2026-04-02',
          type: 'despesa',
          merchant: 'Mercado Exemplo',
          description: 'Compras do mês',
          externalRef: 'api:tx:mercado:60000',
        }),
      });
      expect(createRes.status).toBe(201);
      const createdJson = (await createRes.json()) as {
        ok: boolean;
        transaction: { id: number; invoiceMonth: string };
      };
      expect(createdJson.ok).toBe(true);
      const invoiceMonth = createdJson.transaction.invoiceMonth;

      const patchRes = await fetch(`${status.url}/api/transactions/${createdJson.transaction.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ notes: 'Conferido via API local', status: 'confirmado' }),
      });
      expect(patchRes.status).toBe(200);

      const payRes = await fetch(`${status.url}/api/cards/pay-invoice`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          cardAccount: card.slug,
          paymentAccount: bank.slug,
          invoiceMonth,
          amountCents: 60000,
          date: '2026-04-12',
          externalRef: 'api:pay:2026-04:60000',
        }),
      });
      expect(payRes.status).toBe(201);
      const payJson = (await payRes.json()) as { ok: boolean; invoice: { remainingCents: number } };
      expect(payJson.ok).toBe(true);
      expect(payJson.invoice.remainingCents).toBe(0);

      const sumRes = await fetch(`${status.url}/api/summary?scope=pessoal&month=2026-04`, {
        headers: authHeaders,
      });
      expect(sumRes.status).toBe(200);

      const bakRes = await fetch(`${status.url}/api/backup`, { method: 'POST', headers: authHeaders });
      expect(bakRes.status).toBe(200);
      const bakJson = (await bakRes.json()) as { ok: boolean; backup: { filePath: string } };
      expect(fs.existsSync(bakJson.backup.filePath)).toBe(true);

      const nextToken = regenerateApiToken(tmpDir);
      api.setToken(nextToken);
      const oldTokenRes = await fetch(`${status.url}/api/context`, { headers: authHeaders });
      expect(oldTokenRes.status).toBe(401);
      const newTokenRes = await fetch(`${status.url}/api/context`, {
        headers: { Authorization: `Bearer ${nextToken}` },
      });
      expect(newTokenRes.status).toBe(200);
    } finally {
      await api.stop();
    }
  });

  it('executa comandos da CLI (friendo-cli) ponta a ponta com backup automático antes de escritas', async () => {
    const bank = db.createAccount({
      name: 'Inter PF',
      institutionSlug: 'inter',
      kind: 'conta_corrente',
      owner: 'pessoal',
      openingBalanceCents: 200000,
    });
    const card = db.createAccount({
      name: 'Inter Black',
      institutionSlug: 'inter',
      kind: 'cartao_credito',
      owner: 'pessoal',
      creditLimitCents: 400000,
      closingDay: 10,
      dueDay: 17,
      cardBrand: 'mastercard',
      lastFour: '9876',
      paymentAccountId: bank.id,
    });
    db.createAccount({
      name: 'Conta PJ Principal',
      institutionSlug: 'stone',
      kind: 'conta_corrente',
      owner: 'pj',
      openingBalanceCents: 50000,
    });

    db.close();

    const cliEnv = { ...process.env, FRIENDO_DB_PATH: dbPath };

    const ctxOut = await runCli(['context'], cliEnv);
    expect(ctxOut.exitCode).toBe(0);
    expect((ctxOut.output as { accounts: unknown[] }).accounts.length).toBe(3);

    const recFile = path.join(tmpDir, 'tx-one.json');
    fs.writeFileSync(
      recFile,
      JSON.stringify({
        account: card.slug,
        amountCents: -30000,
        date: '2026-04-05',
        type: 'despesa',
        merchant: 'Livraria Central',
        description: 'Livros técnicos 3x',
        installmentsCount: 3,
        installmentAmountMode: 'total',
        externalRef: 'cli:livraria:30000:3x',
      }),
      'utf8',
    );
    const recOut = await runCli(['record', recFile], cliEnv);
    expect(recOut.exitCode).toBe(0);
    const recData = recOut.output as {
      ok: boolean;
      backupPath: string;
      createdCount: number;
      transaction: { invoiceMonth: string };
    };
    expect(recData.ok).toBe(true);
    expect(recData.createdCount).toBe(3);
    expect(fs.existsSync(recData.backupPath)).toBe(true);

    const batchFile = path.join(tmpDir, 'tx-batch.json');
    fs.writeFileSync(
      batchFile,
      JSON.stringify([
        {
          account: bank.slug,
          amountCents: -4500,
          date: '2026-04-06',
          type: 'despesa',
          merchant: 'Padaria Bairro',
          description: 'Café da manhã',
          externalRef: 'cli:batch:padaria:4500',
        },
        {
          account: bank.slug,
          amountCents: -8900,
          date: '2026-04-07',
          type: 'despesa',
          merchant: 'Farmácia Popular',
          description: 'Medicamentos',
          externalRef: 'cli:batch:farmacia:8900',
        },
      ]),
      'utf8',
    );
    const dryOut = await runCli(['record-batch', batchFile, '--dry-run'], cliEnv);
    expect(dryOut.exitCode).toBe(0);
    expect((dryOut.output as { dryRun: boolean }).dryRun).toBe(true);

    const batchOut = await runCli(['record-batch', batchFile], cliEnv);
    expect(batchOut.exitCode).toBe(0);
    expect((batchOut.output as { created: number }).created).toBe(2);

    const payFile = path.join(tmpDir, 'pay-invoice.json');
    fs.writeFileSync(
      payFile,
      JSON.stringify({
        cardAccount: card.slug,
        paymentAccount: bank.slug,
        invoiceMonth: recData.transaction.invoiceMonth,
        amountCents: 10000,
        date: '2026-04-17',
        externalRef: 'cli:pay:inv:10000',
      }),
      'utf8',
    );
    const payOut = await runCli(['pay-invoice', payFile], cliEnv);
    expect(payOut.exitCode).toBe(0);
    expect((payOut.output as { ok: boolean }).ok).toBe(true);

    const sumOut = await runCli(['summary', '--scope', 'all', '--month', '2026-04'], cliEnv);
    expect(sumOut.exitCode).toBe(0);
    expect((sumOut.output as { ok: boolean }).ok).toBe(true);

    const bakTarget = path.join(tmpDir, 'explicit-backup.db');
    const bakOut = await runCli(['backup', '--out', bakTarget], cliEnv);
    expect(bakOut.exitCode).toBe(0);
    expect(fs.existsSync(bakTarget)).toBe(true);
    expect(FriendoDatabase.isValidBackupFile(bakTarget)).toBe(true);

    db = new FriendoDatabase(dbPath);
  });

  it('gera prompt e guia do Antigravity com contas/cartões reais do usuário e sem módulos removidos', () => {
    const bank = db.createAccount({
      name: 'Nubank Conta PF',
      institutionSlug: 'nubank',
      kind: 'conta_corrente',
      owner: 'pessoal',
      openingBalanceCents: 120000,
    });
    db.createAccount({
      name: 'Stone Empresa PJ',
      institutionSlug: 'stone',
      kind: 'conta_corrente',
      owner: 'pj',
      openingBalanceCents: 80000,
    });
    db.createAccount({
      name: 'Cartão Nubank Violeta',
      institutionSlug: 'nubank',
      kind: 'cartao_credito',
      owner: 'pessoal',
      creditLimitCents: 600000,
      closingDay: 8,
      dueDay: 15,
      cardBrand: 'mastercard',
      lastFour: '7788',
      paymentAccountId: bank.id,
    });

    const userDataMock = path.join(tmpDir, 'user-data');
    const binDirMock = path.join(tmpDir, 'cli-bin');

    const info = syncCodexFiles(db, {
      userDataDir: userDataMock,
      apiUrl: 'http://127.0.0.1:3488',
      apiRunning: true,
      binDir: binDirMock,
      cliScriptPath: path.join(tmpDir, 'cli.cjs'),
      writeShim: true,
    });

    expect(info.accountsSummary.length).toBe(3);
    expect(fs.existsSync(path.join(userDataMock, CODEX_GUIDE_FILENAME))).toBe(true);
    expect(fs.existsSync(path.join(userDataMock, CODEX_CONTEXT_FILENAME))).toBe(true);
    expect(fs.existsSync(info.cliShimPath)).toBe(true);

    expect(info.readyPrompt).toContain('Antigravity');
    expect(info.readyPrompt).toContain('Nubank Conta PF');
    expect(info.readyPrompt).toContain('Stone Empresa PJ');
    expect(info.readyPrompt).toContain('Cartão Nubank Violeta');
    expect(info.readyPrompt).toContain('final 7788');
    expect(info.readyPrompt).toContain('fecha dia 8, vence dia 15');
    expect(info.readyPrompt).toContain('friendo-cli pay-invoice');
    expect(info.readyPrompt).toContain('retirada_prolabore');
    expect(info.readyPrompt).toContain('externalRef');

    const combinedOutput = [
      info.readyPrompt,
      fs.readFileSync(path.join(userDataMock, CODEX_GUIDE_FILENAME), 'utf8'),
      fs.readFileSync(path.join(userDataMock, CODEX_CONTEXT_FILENAME), 'utf8'),
    ].join('\n');

    expect(combinedOutput).not.toMatch(/-----BEGIN\s+PRIVATE\s+KEY-----/i);
    expect(combinedOutput).not.toContain('sync-oliver');

    const readOnlyDir = path.join(tmpDir, 'readonly-codex');
    const roInfo = syncCodexFiles(db, {
      userDataDir: readOnlyDir,
      apiUrl: 'http://127.0.0.1:3488',
      apiRunning: true,
      binDir: binDirMock,
      writeShim: false,
      writeFiles: false,
    });
    expect(roInfo.accountsSummary.length).toBe(3);
    expect(fs.existsSync(readOnlyDir)).toBe(false);
  });

  it('controla ciclo completo de atualização automática via GitHub Releases', async () => {
    expect(extractReleaseNotes('<p>Correções de <b>fatura</b></p>')).toBe('Correções de fatura');
    expect(
      extractReleaseNotes([{ version: '1.1.0', note: 'Novo relatório' }]),
    ).toBe('v1.1.0: Novo relatório');
    expect(formatUpdateError(new Error('net::ERR_INTERNET_DISCONNECTED'))).toContain('Sem conexão');
    expect(formatUpdateError(new Error('HttpError: 404 Cannot find latest.yml'))).toContain('Nenhuma atualização publicada');

    // Em modo não empacotado fica desabilitado com segurança
    const devStates: UpdateState[] = [];
    const devCtrl = new AppUpdaterController({
      currentVersion: '1.0.0',
      isPackaged: false,
      onStateChange: (s) => devStates.push(s),
    });
    devCtrl.start();
    expect(devCtrl.getState().phase).toBe('disabled');
    expect(devCtrl.quitAndInstall().ok).toBe(false);
    devCtrl.stop();

    // Em modo empacotado percorre checking -> available -> downloading -> downloaded -> quitAndInstall
    class FakeUpdater extends EventEmitter {
      autoDownload = false;
      autoInstallOnAppQuit = false;
      allowPrerelease = true;
      quitCalled = false;

      async checkForUpdates() {
        this.emit('checking-for-update');
        this.emit('update-available', {
          version: '1.1.0',
          releaseDate: '2026-12-20T12:00:00Z',
          releaseNotes: 'Melhorias de desempenho',
        });
        this.emit('download-progress', {
          percent: 52.4,
          transferred: 25_000_000,
          total: 50_000_000,
          bytesPerSecond: 5_000_000,
        });
        this.emit('update-downloaded', {
          version: '1.1.0',
          releaseDate: '2026-12-20T12:00:00Z',
          releaseNotes: 'Melhorias de desempenho',
        });
      }

      async downloadUpdate() {
        return;
      }

      quitAndInstall() {
        this.quitCalled = true;
      }
    }

    const fake = new FakeUpdater();
    const seen: UpdateState[] = [];
    let backupRan = false;
    const prodCtrl = new AppUpdaterController({
      currentVersion: '1.0.0',
      isPackaged: true,
      onStateChange: (s) => seen.push(s),
      onBeforeQuitAndInstall: () => {
        backupRan = true;
      },
      loadUpdater: () => fake,
    });

    prodCtrl.start();
    expect(fake.autoDownload).toBe(true);
    expect(fake.autoInstallOnAppQuit).toBe(true);
    expect(fake.allowPrerelease).toBe(false);

    const finalState = await prodCtrl.checkNow();
    expect(finalState.phase).toBe('downloaded');
    expect(finalState.availableVersion).toBe('1.1.0');
    expect(finalState.downloadPercent).toBe(100);
    expect(finalState.releaseNotes).toBe('Melhorias de desempenho');
    expect(seen.map((s) => s.phase)).toContain('downloading');

    const quitRes = prodCtrl.quitAndInstall();
    expect(quitRes.ok).toBe(true);
    expect(backupRan).toBe(true);
    expect(fake.quitCalled).toBe(true);
    prodCtrl.stop();
  });

  it('gera shim friendo-cli.cmd com CRLF e chcp 65001 e executa via cmd.exe /c em caminho com acento (Friendo Finanças)', () => {
    const accentedDir = path.join(tmpDir, 'Friendo Finanças', 'resources', 'cli');
    fs.mkdirSync(accentedDir, { recursive: true });
    const fakeCliScript = path.join(accentedDir, 'cli.cjs');
    fs.writeFileSync(
      fakeCliScript,
      `process.stdout.write(JSON.stringify({ ok: true, argv: process.argv.slice(2), noWarnings: process.env.NODE_NO_WARNINGS }));\n`,
      'utf8',
    );

    const binDirMock = path.join(tmpDir, 'Friendo Finanças', 'bin');
    const shimPath = ensureCliShim({
      binDir: binDirMock,
      cliScriptPath: fakeCliScript,
      isPackaged: false,
    });

    const shimRaw = fs.readFileSync(shimPath, 'utf8');
    expect(shimRaw).toContain('\r\n');
    expect(shimRaw.replace(/\r\n/g, '')).not.toContain('\n');
    expect(shimRaw).toContain('chcp 65001');

    if (process.platform === 'win32') {
      const stdout = execFileSync('cmd.exe', ['/d', '/c', shimPath, 'help', '--check'], {
        encoding: 'utf8',
        windowsHide: true,
      });
      const parsed = JSON.parse(stdout.trim()) as {
        ok: boolean;
        argv: string[];
        noWarnings: string;
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.argv).toEqual(['help', '--check']);
      expect(parsed.noWarnings).toBe('1');
    }
  });

  it('formata corretamente a mensagem de sucesso para Pró-labore, Transferência e parcelamento no cartão', () => {
    const pf = db.createAccount({
      name: 'Banco PF',
      institutionSlug: 'nubank',
      kind: 'conta_corrente',
      owner: 'pessoal',
      openingBalanceCents: 100000,
    });
    const pj = db.createAccount({
      name: 'Banco PJ',
      institutionSlug: 'inter',
      kind: 'conta_corrente',
      owner: 'pj',
      openingBalanceCents: 500000,
    });
    const card = db.createAccount({
      name: 'Cartão PF',
      institutionSlug: 'nubank',
      kind: 'cartao_credito',
      owner: 'pessoal',
      creditLimitCents: 300000,
      closingDay: 15,
      dueDay: 22,
      paymentAccountId: pf.id,
    });

    const prolabore = db.createTransaction({
      account: pj.slug,
      destinationAccount: pf.slug,
      amountCents: -150000,
      date: '2026-12-10',
      type: 'retirada_prolabore',
      description: 'Retirada mensal',
      externalRef: 'test:msg:prolabore',
    });
    expect(prolabore.createdCount).toBe(2);
    expect(formatTransactionSaveMessage('retirada_prolabore', prolabore)).toBe(
      'Retirada / Pró-labore registrada nas contas PJ e Pessoal.',
    );

    const transfer = db.createTransaction({
      account: pj.slug,
      destinationAccount: pf.slug,
      amountCents: -25000,
      date: '2026-12-10',
      type: 'transferencia_interna',
      description: 'Transferência entre contas',
      externalRef: 'test:msg:transfer',
    });
    expect(transfer.createdCount).toBe(2);
    expect(formatTransactionSaveMessage('transferencia_interna', transfer)).toBe(
      'Transferência interna pareada registrada nas duas contas.',
    );

    const installments = db.createTransaction({
      account: card.slug,
      amountCents: -60000,
      date: '2026-12-10',
      type: 'despesa',
      description: 'Notebook',
      installmentsCount: 6,
      installmentAmountMode: 'total',
      externalRef: 'test:msg:card6x',
    });
    expect(installments.createdCount).toBe(6);
    expect(formatTransactionSaveMessage('despesa', installments)).toBe(
      '6 parcelas registradas no cartão com sucesso.',
    );

    const single = db.createTransaction({
      account: pf.slug,
      amountCents: -5000,
      date: '2026-12-10',
      type: 'despesa',
      description: 'Padaria',
      externalRef: 'test:msg:single',
    });
    expect(formatTransactionSaveMessage('despesa', single)).toBe(
      'Lançamento registrado com sucesso.',
    );

    const dup = db.createTransaction({
      account: pf.slug,
      amountCents: -5000,
      date: '2026-12-10',
      type: 'despesa',
      description: 'Padaria',
      externalRef: 'test:msg:single',
    });
    expect(dup.status).toBe('duplicado');
    expect(formatTransactionSaveMessage('despesa', dup)).toBe(dup.message);
  });
});

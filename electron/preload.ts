// Ponte segura de contexto (contextBridge) expondo window.friendoApi conforme FriendoDesktopApi.

import { contextBridge, ipcRenderer } from 'electron';
import type { FriendoDesktopApi, UpdateState } from '../src/shared/types';

const api: FriendoDesktopApi = {
  dashboard: {
    get: (params) => ipcRenderer.invoke('dashboard:get', params),
  },
  profile: {
    get: () => ipcRenderer.invoke('profile:get'),
    update: (patch) => ipcRenderer.invoke('profile:update', patch),
    completeSetup: (payload) => ipcRenderer.invoke('profile:completeSetup', payload),
  },
  accounts: {
    list: (scope) => ipcRenderer.invoke('accounts:list', scope),
    create: (input) => ipcRenderer.invoke('accounts:create', input),
    update: (id, patch) => ipcRenderer.invoke('accounts:update', id, patch),
    remove: (id) => ipcRenderer.invoke('accounts:remove', id),
  },
  cards: {
    getInvoiceDetails: (cardAccountId, invoiceMonth) =>
      ipcRenderer.invoke('cards:getInvoiceDetails', cardAccountId, invoiceMonth),
    payInvoice: (input) => ipcRenderer.invoke('cards:payInvoice', input),
  },
  transactions: {
    list: (filter) => ipcRenderer.invoke('transactions:list', filter),
    create: (input) => ipcRenderer.invoke('transactions:create', input),
    update: (id, patch) => ipcRenderer.invoke('transactions:update', id, patch),
    remove: (id) => ipcRenderer.invoke('transactions:remove', id),
    exportCsv: (filter) => ipcRenderer.invoke('transactions:exportCsv', filter),
  },
  rules: {
    list: () => ipcRenderer.invoke('rules:list'),
    create: (input) => ipcRenderer.invoke('rules:create', input),
    remove: (id) => ipcRenderer.invoke('rules:remove', id),
  },
  bills: {
    create: (input) => ipcRenderer.invoke('bills:create', input),
    update: (id, patch) => ipcRenderer.invoke('bills:update', id, patch),
    pay: (id, payload) => ipcRenderer.invoke('bills:pay', id, payload),
    remove: (id) => ipcRenderer.invoke('bills:remove', id),
  },
  budgets: {
    upsert: (input) => ipcRenderer.invoke('budgets:upsert', input),
    remove: (id) => ipcRenderer.invoke('budgets:remove', id),
  },
  goals: {
    create: (input) => ipcRenderer.invoke('goals:create', input),
    update: (id, patch) => ipcRenderer.invoke('goals:update', id, patch),
    remove: (id) => ipcRenderer.invoke('goals:remove', id),
  },
  loans: {
    create: (input) => ipcRenderer.invoke('loans:create', input),
    update: (id, patch) => ipcRenderer.invoke('loans:update', id, patch),
    remove: (id) => ipcRenderer.invoke('loans:remove', id),
  },
  simulation: {
    run: (input) => ipcRenderer.invoke('simulation:run', input),
  },
  insights: {
    dismiss: (id, status) => ipcRenderer.invoke('insights:dismiss', id, status),
  },
  imports: {
    previewFile: (payload) => ipcRenderer.invoke('imports:previewFile', payload),
    commitFile: (payload) => ipcRenderer.invoke('imports:commitFile', payload),
    previewAiJson: (payload) => ipcRenderer.invoke('imports:previewAiJson', payload),
    commitAiJson: (payload) => ipcRenderer.invoke('imports:commitAiJson', payload),
  },
  updater: {
    getState: () => ipcRenderer.invoke('updater:getState'),
    checkNow: () => ipcRenderer.invoke('updater:checkNow'),
    downloadNow: () => ipcRenderer.invoke('updater:downloadNow'),
    quitAndInstall: () => ipcRenderer.invoke('updater:quitAndInstall'),
    openReleasesPage: () => ipcRenderer.invoke('updater:openReleasesPage'),
    onStateChanged: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, state: UpdateState) => {
        listener(state);
      };
      ipcRenderer.on('updater:state', handler);
      return () => {
        ipcRenderer.removeListener('updater:state', handler);
      };
    },
  },
  codex: {
    getInfo: () => ipcRenderer.invoke('codex:getInfo'),
    regenerateToken: () => ipcRenderer.invoke('codex:regenerateToken'),
    exportGuideFile: () => ipcRenderer.invoke('codex:exportGuideFile'),
    copyPrompt: () => ipcRenderer.invoke('codex:copyPrompt'),
    ensureCliInPath: () => ipcRenderer.invoke('codex:ensureCliInPath'),
  },
  backup: {
    createManual: () => ipcRenderer.invoke('backup:createManual'),
    restoreManual: () => ipcRenderer.invoke('backup:restoreManual'),
    listAuto: () => ipcRenderer.invoke('backup:listAuto'),
    openFolder: () => ipcRenderer.invoke('backup:openFolder'),
  },
};

contextBridge.exposeInMainWorld('friendoApi', api);

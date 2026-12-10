import { createContext, useContext } from 'react';
import type {
  AccountView,
  BillView,
  CreditCardSummary,
  DashboardData,
  GoalView,
  LoanView,
  RouteState,
  SectionId,
  TxFilterParams,
  TxView,
  ViewScope,
} from '@shared/types';

export type DialogState =
  | { kind: 'manual'; defaultAccountSlug?: string; defaultType?: 'despesa' | 'receita' | 'transferencia_interna' | 'retirada_prolabore' }
  | { kind: 'tx'; tx: TxView }
  | { kind: 'account'; account: AccountView | null; forceCreditCard?: boolean }
  | { kind: 'pay-invoice'; card: CreditCardSummary; invoiceMonth: string }
  | { kind: 'bill'; bill: BillView | null }
  | { kind: 'budget'; categorySlug: string; categoryName: string; limitCents: number | null }
  | { kind: 'goal'; goal: GoalView | null }
  | { kind: 'loan'; loan: LoanView | null }
  | { kind: 'settings'; initialTab?: 'geral' | 'perfil' | 'codex' | 'atualizacoes' | 'backup' };

export interface AppContextValue {
  data: DashboardData;
  scope: ViewScope;
  setScope: (scope: ViewScope) => void;
  month: string;
  setMonth: (month: string) => void;
  route: RouteState;
  go: (section: SectionId, tab?: string) => void;
  showTransactions: (patch: Partial<TxFilterParams>) => void;
  txFilters: TxFilterParams;
  setTxFilters: (next: TxFilterParams) => void;
  busy: boolean;
  hidden: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  toggleHidden: () => void;
  openDialog: (dialog: DialogState | null) => void;
  closeDialog: () => void;
  reload: (silent?: boolean) => Promise<void>;
  notify: (msg: string) => void;
  fail: (msg: string) => void;
  openSetupWizard: () => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp deve ser usado dentro de AppContext.Provider');
  return ctx;
}

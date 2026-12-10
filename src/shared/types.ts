// Contratos compartilhados entre processo principal (Electron), banco SQLite, CLI e interface React.
// Valores monetários são sempre inteiros em centavos (negativo = saída, positivo = entrada).

export type OwnerScope = 'pessoal' | 'pj';
export type ViewScope = 'pessoal' | 'pj' | 'all';

export type AccountKind =
  | 'conta_corrente'
  | 'poupanca'
  | 'carteira_digital'
  | 'dinheiro'
  | 'beneficios'
  | 'cartao_credito';

export type CardBrand = 'visa' | 'mastercard' | 'elo' | 'amex' | 'hipercard' | 'outro';

export type TxType =
  | 'despesa'
  | 'receita'
  | 'transferencia_interna'
  | 'retirada_prolabore'
  | 'pagamento_fatura'
  | 'estorno';

export type TxOrigin = 'manual' | 'extrato' | 'codex' | 'print' | 'parcelamento';
export type TxStatus = 'confirmado' | 'a_revisar';
export type CategoryScope = 'pessoal' | 'pj' | 'ambos';
export type CategoryKind = 'despesa' | 'receita';
export type InvoiceStatus = 'aberta' | 'fechada' | 'paga' | 'parcial' | 'futura';

export interface AppProfile {
  userName: string;
  companyName: string;
  cpf: string; // apenas dígitos, uso estritamente local
  cnpj: string; // apenas dígitos, uso estritamente local
  ownNameAliases: string[];
  enableBusiness: boolean;
  setupCompleted: boolean;
  theme: 'light' | 'dark';
  defaultScope: ViewScope;
  localApiPort: number;
}

export interface AccountInput {
  name: string;
  institutionSlug: string;
  kind: AccountKind;
  owner: OwnerScope;
  restricted?: boolean;
  openingBalanceCents?: number;
  openingDate?: string | null;
  notes?: string;
  // Campos específicos de cartão de crédito (quando kind === 'cartao_credito')
  creditLimitCents?: number | null;
  closingDay?: number | null;
  dueDay?: number | null;
  cardBrand?: CardBrand | null;
  lastFour?: string | null;
  paymentAccountId?: number | null;
  initialUsedLimitCents?: number | null;
}

export interface InvoiceCycleSummary {
  month: string; // YYYY-MM (mês de vencimento da fatura)
  closingDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  totalCents: number; // soma líquida de compras - estornos do ciclo (positivo)
  paidCents: number; // total já pago nesta fatura
  remainingCents: number; // max(0, totalCents - paidCents)
  status: InvoiceStatus;
  itemsCount: number;
}

export interface CreditCardSummary {
  accountId: number;
  slug: string;
  name: string;
  institutionSlug: string;
  owner: OwnerScope;
  cardBrand: CardBrand | null;
  lastFour: string | null;
  paymentAccountId: number | null;
  paymentAccountName: string | null;
  limitTotalCents: number;
  limitUsedCents: number;
  limitAvailableCents: number;
  usagePct: number;
  closingDay: number;
  dueDay: number;
  bestPurchaseDay: number;
  currentInvoice: InvoiceCycleSummary;
  closedUnpaidInvoices: InvoiceCycleSummary[];
  upcomingInvoices: InvoiceCycleSummary[];
  pastInvoices: InvoiceCycleSummary[];
}

export interface AccountView {
  id: number;
  slug: string;
  name: string;
  institutionSlug: string;
  kind: AccountKind;
  owner: OwnerScope;
  restricted: boolean;
  currency: string;
  openingBalanceCents: number;
  openingDate: string | null;
  archived: boolean;
  sort: number;
  notes: string | null;
  creditLimitCents: number | null;
  closingDay: number | null;
  dueDay: number | null;
  cardBrand: CardBrand | null;
  lastFour: string | null;
  paymentAccountId: number | null;
  balanceCents: number;
  lastTransactionDate: string | null;
  lastImportDate: string | null;
  stale: boolean;
  creditCard?: CreditCardSummary | null;
}

export interface CategoryView {
  id: number;
  slug: string;
  name: string;
  parentId: number | null;
  parentSlug: string | null;
  kind: CategoryKind;
  scope: CategoryScope;
  icon: string;
  color: string;
  sort: number;
}

export interface TxView {
  id: number;
  accountId: number;
  account: {
    id: number;
    slug: string;
    name: string;
    institutionSlug: string;
    kind: AccountKind;
    owner: OwnerScope;
  };
  date: string; // YYYY-MM-DD (data da compra ou lançamento)
  time: string | null;
  amountCents: number; // negativo = saída, positivo = entrada
  currency: string;
  type: TxType;
  kind: string | null;
  category: {
    id: number;
    slug: string;
    name: string;
    parentSlug: string | null;
  } | null;
  merchant: string | null;
  counterparty: string | null;
  description: string;
  origin: TxOrigin;
  status: TxStatus;
  reviewReason: string | null;
  aiConfidence: number | null;
  statementMatched: boolean;
  transferGroup: string | null;
  transferPeerId: number | null;
  linkedId: number | null;
  invoiceMonth: string | null; // YYYY-MM da fatura do cartão
  installmentGroupId: string | null;
  installmentNumber: number | null;
  installmentTotal: number | null;
  notes: string | null;
  locked: boolean;
  externalId: string | null;
  createdAt: string;
}

export interface CreateTxInput {
  account: string | number; // slug, nome ou id
  amountCents?: number;
  amount?: number | string;
  date?: string; // YYYY-MM-DD
  time?: string | null;
  type?: TxType;
  category?: string | null; // slug ou nome
  merchant?: string | null;
  counterparty?: string | null;
  description?: string | null;
  origin?: TxOrigin;
  externalRef?: string | null;
  confidence?: number;
  notes?: string | null;
  // Transferência / Retirada Pró-labore pareada
  destinationAccount?: string | number | null;
  // Cartão de crédito
  invoiceMonth?: string | null; // YYYY-MM
  installmentsCount?: number; // >= 2 gera parcelas automaticamente
  installmentAmountMode?: 'total' | 'per_installment';
}

export interface CreateTxResult {
  status: 'criado' | 'duplicado' | 'ja_no_extrato';
  message: string;
  transaction: TxView;
  createdCount: number;
  installmentsCreated?: TxView[];
}

export interface UpdateTxInput {
  category?: string | null;
  type?: TxType;
  merchant?: string | null;
  counterparty?: string | null;
  description?: string | null;
  notes?: string | null;
  status?: TxStatus;
  date?: string;
  amountCents?: number;
  account?: string | number;
  invoiceMonth?: string | null;
  learn?: boolean;
  rulePattern?: string;
  applyToSimilar?: boolean;
}

export interface PayInvoiceInput {
  cardAccount: string | number;
  paymentAccount: string | number;
  invoiceMonth: string; // YYYY-MM
  amountCents: number; // positivo
  date: string; // YYYY-MM-DD
  notes?: string;
  externalRef?: string;
}

export interface PayInvoiceResult {
  status: 'criado' | 'duplicado';
  paymentId: number;
  bankTransactionId: number;
  invoice: InvoiceCycleSummary;
}

export interface TxFilterParams {
  scope?: ViewScope;
  month?: string;
  from?: string;
  to?: string;
  account?: string;
  category?: string;
  type?: string;
  status?: string;
  origin?: string;
  invoiceMonth?: string;
  onlyInstallments?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface TxListResult {
  total: number;
  sumCents: number;
  items: TxView[];
}

export interface RuleView {
  id: number;
  pattern: string;
  label: string;
  categoryId: number;
  categorySlug: string;
  categoryName: string;
  txType: TxType | null;
  forceReview: boolean;
  confidence: number;
  note: string | null;
  source: 'seed' | 'aprendida' | 'heuristica';
  hits: number;
}

export interface BillView {
  id: number;
  name: string;
  owner: OwnerScope;
  category: { id: number; slug: string; name: string } | null;
  account: { id: number; slug: string; name: string; institutionSlug: string } | null;
  amountCents: number | null;
  dueDay: number | null;
  dueDate: string | null;
  typicalDay: number | null;
  active: boolean;
  status: 'pago' | 'pendente' | 'atrasado';
  paidCents: number | null;
  transactionId: number | null;
  lastPayment: { date: string; amountCents: number } | null;
  matchCandidate: { id: number; date: string; amountCents: number; label: string } | null;
  notes: string | null;
}

export interface BillInput {
  name: string;
  owner: OwnerScope;
  category?: string | null;
  account?: string | number | null;
  amountCents?: number | null;
  dueDay?: number | null;
  active?: boolean;
  notes?: string | null;
}

export interface BudgetItemView {
  id: number;
  owner: OwnerScope;
  month: string;
  category: { id: number; slug: string; name: string };
  limitCents: number;
  spentCents: number;
  remainingCents: number;
  pct: number;
  alert: null | 'atencao' | 'estourado';
}

export interface BudgetSuggestion {
  category: { id: number; slug: string; name: string };
  averageCents: number;
  suggestedCents: number;
}

export interface GoalView {
  id: number;
  name: string;
  owner: OwnerScope;
  kind: 'pessoal' | 'reserva' | 'equipamento' | 'viagem' | 'outro';
  targetCents: number;
  savedCents: number;
  remainingCents: number;
  progressPct: number;
  deadline: string | null;
  monthsLeft: number | null;
  monthlyNeededCents: number;
  notes: string | null;
}

export interface GoalInput {
  name: string;
  owner: OwnerScope;
  kind?: GoalView['kind'];
  targetCents: number;
  savedCents?: number;
  addSavedCents?: number;
  deadline?: string | null;
  notes?: string | null;
}

export interface LoanView {
  id: number;
  name: string;
  lender: string;
  owner: OwnerScope;
  principalCents: number;
  totalCents: number;
  monthlyCents: number;
  months: number;
  paidMonths: number;
  remainingCents: number;
  firstDueDate: string;
  settled: boolean;
  settledDate: string | null;
  notes: string | null;
}

export interface LoanInput {
  name: string;
  lender: string;
  owner: OwnerScope;
  principalCents: number;
  totalCents: number;
  monthlyCents: number;
  months: number;
  paidMonths?: number;
  firstDueDate: string;
  notes?: string | null;
}

export interface PurchaseSimulationInput {
  scope: OwnerScope;
  mode: 'cash' | 'credit';
  amountCents: number;
  date: string; // YYYY-MM-DD
  accountId: number;
  installmentsCount?: number; // quando mode === 'credit'
  delayIncomeDays?: number;
}

export interface PurchaseSimulationResult {
  mode: 'cash' | 'credit';
  amountCents: number;
  installmentsCount: number;
  installmentCents: number;
  accountName: string;
  canAfford: boolean;
  // Para modo à vista (caixa 30 dias)
  cashCheck?: {
    currentBalanceCents: number;
    minBalanceWithoutCents: number;
    minBalanceWithCents: number;
    minBalanceDate: string;
    goesNegative: boolean;
    firstNegativeDate: string | null;
    series: Array<{ date: string; withoutCents: number; withCents: number }>;
  };
  // Para modo cartão de crédito
  creditCheck?: {
    limitTotalCents: number;
    limitAvailableBeforeCents: number;
    limitAvailableAfterCents: number;
    fitsLimit: boolean;
    affectedInvoices: Array<{
      month: string;
      dueDate: string;
      beforeCents: number;
      addedCents: number;
      afterCents: number;
    }>;
  };
  warnings: string[];
  assumptions: string[];
}

export interface InsightView {
  id: number;
  key: string;
  scope: ViewScope;
  kind: string;
  title: string;
  text: string;
  tone: 'info' | 'warning' | 'good';
  status: 'novo' | 'aceito' | 'ignorado';
  createdAt: string;
}

export interface ImportPreviewRow {
  date: string;
  amountCents: number;
  description: string;
  merchant: string | null;
  type: TxType;
  categoryName: string | null;
  status: TxStatus;
  action: 'novo' | 'duplicado' | 'casado_manual';
  installmentsCount?: number;
  invoiceMonth?: string | null;
}

export interface ImportResultView {
  committed: boolean;
  fileName: string;
  format: 'ofx' | 'csv' | 'ai_json';
  accountSlug: string;
  accountName: string;
  periodStart: string | null;
  periodEnd: string | null;
  alreadyImported: boolean;
  counts: {
    rows: number;
    inserted: number;
    duplicates: number;
    matched: number;
  };
  warnings: string[];
  preview: ImportPreviewRow[];
}

export type UpdatePhase =
  | 'idle'
  | 'disabled'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateState {
  phase: UpdatePhase;
  currentVersion: string;
  availableVersion: string | null;
  releaseDate: string | null;
  releaseNotes: string | null;
  downloadPercent: number;
  transferredBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
  lastCheckedAt: string | null;
  error: string | null;
  isPackaged: boolean;
  repoUrl: string;
}

export interface CodexIntegrationInfo {
  cliCommand: string;
  cliAvailableInPath: boolean;
  cliShimPath: string;
  apiUrl: string;
  apiRunning: boolean;
  guideFileName: string;
  contextFileName: string;
  readyPrompt: string;
  accountsSummary: Array<{
    slug: string;
    name: string;
    owner: OwnerScope;
    kind: AccountKind;
    lastFour: string | null;
  }>;
}

export interface BackupInfo {
  filePath: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

export interface SetupWizardPayload {
  profile: {
    userName: string;
    companyName: string;
    cpf: string;
    cnpj: string;
    enableBusiness: boolean;
  };
  accounts: AccountInput[];
  creditCards: AccountInput[];
}

export interface DashboardData {
  profile: AppProfile;
  scope: ViewScope;
  month: string;
  asOf: string;
  summary: {
    cashBalanceCents: number;
    personalCashCents: number;
    businessCashCents: number;
    benefitsBalanceCents: number;
    hasBenefitsAccount: boolean;
    creditLimitTotalCents: number;
    creditLimitUsedCents: number;
    creditLimitAvailableCents: number;
    openInvoicesTotalCents: number;
    monthIncomeCents: number;
    monthExpenseCents: number;
    monthWithdrawalsCents: number;
    monthNetCents: number;
    reviewCount: number;
    accounts: AccountView[];
    creditCards: CreditCardSummary[];
  };
  businessOverview: {
    revenueMonthCents: number;
    expensesMonthCents: number;
    operatingProfitCents: number;
    withdrawalsMonthCents: number;
    retainedCashMonthCents: number;
  };
  balanceSeries: Array<{ date: string; cents: number }>;
  spendingPace: {
    today: number;
    lastDay: number;
    spentCents: number;
    previousAtSameDayCents: number;
    previousTotalCents: number;
    previousMonth: string;
    points: Array<{ day: number; currentCents: number | null; previousCents: number | null }>;
  };
  monthlyTrend: Array<{
    month: string;
    partial: boolean;
    incomeCents: number;
    expenseCents: number;
    withdrawalsCents: number;
    closingCents: number | null;
  }>;
  categoriesComparison: {
    previousMonth: string;
    partial: boolean;
    previousThrough: string;
    items: Array<{
      slug: string;
      name: string;
      spentCents: number;
      previousCents: number;
      count: number;
    }>;
  };
  monthPlan: {
    incomePlannedCents: number;
    incomeDoneCents: number;
    billsPlannedCents: number;
    billsDoneCents: number;
    billsLeftCents: number;
    cardInvoicesDueCents: number;
    loansDueCents: number;
    budgetsPlannedCents: number;
    budgetsSpentCents: number;
    budgetsLeftCents: number;
    unplannedCents: number;
    projection: {
      balanceCents: number;
      expectedIncomeCents: number;
      pendingBillsCents: number;
      pendingInvoicesCents: number;
      pendingLoansCents: number;
      budgetLeftCents: number;
      endCents: number;
      endDate: string;
    } | null;
  };
  bills: {
    pending: BillView[];
    paid: BillView[];
    inactive: BillView[];
    totalCents: number;
    pendingCents: number;
    paidCents: number;
    withoutDueDay: number;
  };
  budgets: {
    items: BudgetItemView[];
    totalLimitCents: number;
    totalSpentCents: number;
    suggestions: BudgetSuggestion[];
  };
  goals: GoalView[];
  loans: LoanView[];
  transactions: TxListResult;
  review: TxListResult;
  rules: RuleView[];
  categories: CategoryView[];
  insights: InsightView[];
  mismatches: Array<{
    accountSlug: string;
    accountName: string;
    date: string;
    expectedCents: number;
    computedCents: number;
    diffCents: number;
  }>;
  codex: CodexIntegrationInfo;
}

export type SectionId = 'inicio' | 'lancamentos' | 'planejar' | 'contas' | 'relatorios';

export interface RouteState {
  section: SectionId;
  tab: string;
}

export interface FriendoDesktopApi {
  dashboard: {
    get(params: { scope: ViewScope; month: string }): Promise<DashboardData>;
  };
  profile: {
    get(): Promise<AppProfile>;
    update(patch: Partial<AppProfile>): Promise<AppProfile>;
    completeSetup(payload: SetupWizardPayload): Promise<{ profile: AppProfile }>;
  };
  accounts: {
    list(scope?: ViewScope): Promise<AccountView[]>;
    create(input: AccountInput): Promise<AccountView>;
    update(id: number, patch: Partial<AccountInput> & { archived?: boolean }): Promise<AccountView>;
    remove(id: number): Promise<{ ok: boolean; error?: string }>;
  };
  cards: {
    getInvoiceDetails(cardAccountId: number, invoiceMonth: string): Promise<{
      invoice: InvoiceCycleSummary;
      transactions: TxView[];
    }>;
    payInvoice(input: PayInvoiceInput): Promise<PayInvoiceResult>;
  };
  transactions: {
    list(filter: TxFilterParams): Promise<TxListResult>;
    create(input: CreateTxInput): Promise<CreateTxResult>;
    update(id: number, patch: UpdateTxInput): Promise<{ transaction: TxView; learnedRule: { id: number; pattern: string } | null; appliedTo: number }>;
    remove(id: number): Promise<{ ok: boolean }>;
    exportCsv(filter: TxFilterParams): Promise<{ ok: boolean; filePath?: string; canceled?: boolean }>;
  };
  rules: {
    list(): Promise<RuleView[]>;
    create(input: { pattern: string; label?: string; category: string; txType?: TxType | null }): Promise<RuleView>;
    remove(id: number): Promise<{ ok: boolean }>;
  };
  bills: {
    create(input: BillInput): Promise<BillView>;
    update(id: number, patch: Partial<BillInput>): Promise<BillView>;
    pay(id: number, payload: { month: string; status: 'pago' | 'pendente'; transactionId?: number | null }): Promise<{ ok: boolean }>;
    remove(id: number): Promise<{ ok: boolean }>;
  };
  budgets: {
    upsert(input: { owner: OwnerScope; month: string; category: string; limitCents: number; applyDefault?: boolean }): Promise<{ ok: boolean }>;
    remove(id: number): Promise<{ ok: boolean }>;
  };
  goals: {
    create(input: GoalInput): Promise<GoalView>;
    update(id: number, patch: Partial<GoalInput>): Promise<GoalView>;
    remove(id: number): Promise<{ ok: boolean }>;
  };
  loans: {
    create(input: LoanInput): Promise<LoanView>;
    update(id: number, patch: Partial<LoanInput> & { settled?: boolean; settledDate?: string | null }): Promise<LoanView>;
    remove(id: number): Promise<{ ok: boolean }>;
  };
  simulation: {
    run(input: PurchaseSimulationInput): Promise<PurchaseSimulationResult>;
  };
  insights: {
    dismiss(id: number, status: 'aceito' | 'ignorado'): Promise<{ ok: boolean }>;
  };
  imports: {
    previewFile(payload: { fileName: string; contentBase64: string; accountSlug: string }): Promise<ImportResultView>;
    commitFile(payload: { fileName: string; contentBase64: string; accountSlug: string }): Promise<ImportResultView>;
    previewAiJson(payload: { jsonText: string; defaultAccountSlug?: string }): Promise<ImportResultView>;
    commitAiJson(payload: { jsonText: string; defaultAccountSlug?: string }): Promise<ImportResultView>;
  };
  updater: {
    getState(): Promise<UpdateState>;
    checkNow(): Promise<UpdateState>;
    downloadNow(): Promise<UpdateState>;
    quitAndInstall(): Promise<{ ok: boolean; error?: string }>;
    openReleasesPage(): Promise<void>;
    onStateChanged(listener: (state: UpdateState) => void): () => void;
  };
  codex: {
    getInfo(): Promise<CodexIntegrationInfo>;
    regenerateToken(): Promise<CodexIntegrationInfo>;
    exportGuideFile(): Promise<{ ok: boolean; filePath?: string; canceled?: boolean }>;
    copyPrompt(): Promise<{ ok: boolean }>;
    ensureCliInPath(): Promise<{ ok: boolean; message: string }>;
  };
  backup: {
    createManual(): Promise<BackupInfo | null>;
    restoreManual(): Promise<{ ok: boolean; message: string }>;
    listAuto(): Promise<BackupInfo[]>;
    openFolder(): Promise<void>;
  };
}

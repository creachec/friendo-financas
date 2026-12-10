// Catálogo offline dos principais bancos, bancos digitais, maquininhas PJ e cartões de benefício do Brasil.
// Cada instituição possui cor oficial, sigla/símbolo vetorial nítido e suporte total aos modos claro e escuro.

export type BankGroup = 'tradicional' | 'digital' | 'pj_maquininha' | 'beneficios' | 'dinheiro';

export interface BankCatalogItem {
  slug: string;
  name: string;
  shortName: string;
  group: BankGroup;
  bgColor: string;
  fgColor: string;
  accentColor?: string;
  monogram: string;
  /** Código de símbolo geométrico renderizado pelo BankLogo.tsx */
  emblem:
    | 'nubank'
    | 'itau'
    | 'bradesco'
    | 'bb'
    | 'caixa'
    | 'santander'
    | 'inter'
    | 'c6'
    | 'btg'
    | 'mercado-pago'
    | 'pagbank'
    | 'picpay'
    | 'cora'
    | 'stone'
    | 'infinitepay'
    | 'sumup'
    | 'asaas'
    | 'sicredi'
    | 'sicoob'
    | 'safra'
    | 'banrisul'
    | 'neon'
    | 'will'
    | 'next'
    | 'original'
    | 'wise'
    | 'nomad'
    | 'binance'
    | 'ifood'
    | 'alelo'
    | 'pluxee'
    | 'ticket'
    | 'vr'
    | 'flash'
    | 'caju'
    | 'cash'
    | 'generic';
  supportsCreditCard?: boolean;
  popular?: boolean;
}

export const BANK_CATALOG: BankCatalogItem[] = [
  // Bancos digitais mais populares
  { slug: 'nubank', name: 'Nubank', shortName: 'Nubank', group: 'digital', bgColor: '#820AD1', fgColor: '#FFFFFF', monogram: 'nu', emblem: 'nubank', supportsCreditCard: true, popular: true },
  { slug: 'itau', name: 'Itaú', shortName: 'Itaú', group: 'tradicional', bgColor: '#FF6200', fgColor: '#FFFFFF', accentColor: '#003399', monogram: 'Itaú', emblem: 'itau', supportsCreditCard: true, popular: true },
  { slug: 'bradesco', name: 'Bradesco', shortName: 'Bradesco', group: 'tradicional', bgColor: '#CC092F', fgColor: '#FFFFFF', monogram: 'Br', emblem: 'bradesco', supportsCreditCard: true, popular: true },
  { slug: 'bb', name: 'Banco do Brasil', shortName: 'BB', group: 'tradicional', bgColor: '#F8D117', fgColor: '#003882', accentColor: '#003882', monogram: 'BB', emblem: 'bb', supportsCreditCard: true, popular: true },
  { slug: 'caixa', name: 'Caixa Econômica', shortName: 'Caixa', group: 'tradicional', bgColor: '#005CA9', fgColor: '#FFFFFF', accentColor: '#F39200', monogram: 'CX', emblem: 'caixa', supportsCreditCard: true, popular: true },
  { slug: 'santander', name: 'Santander', shortName: 'Santander', group: 'tradicional', bgColor: '#EC0000', fgColor: '#FFFFFF', monogram: 'S', emblem: 'santander', supportsCreditCard: true, popular: true },
  { slug: 'inter', name: 'Banco Inter', shortName: 'Inter', group: 'digital', bgColor: '#FF7A00', fgColor: '#FFFFFF', monogram: 'inter', emblem: 'inter', supportsCreditCard: true, popular: true },
  { slug: 'mercado-pago', name: 'Mercado Pago', shortName: 'Mercado Pago', group: 'digital', bgColor: '#009EE3', fgColor: '#FFFFFF', monogram: 'MP', emblem: 'mercado-pago', supportsCreditCard: true, popular: true },
  { slug: 'c6', name: 'C6 Bank', shortName: 'C6 Bank', group: 'digital', bgColor: '#18181B', fgColor: '#FFFFFF', monogram: 'C6', emblem: 'c6', supportsCreditCard: true, popular: true },
  { slug: 'btg', name: 'BTG Pactual', shortName: 'BTG', group: 'digital', bgColor: '#001E62', fgColor: '#FFFFFF', monogram: 'BTG', emblem: 'btg', supportsCreditCard: true, popular: true },
  { slug: 'picpay', name: 'PicPay', shortName: 'PicPay', group: 'digital', bgColor: '#21C25E', fgColor: '#FFFFFF', monogram: 'PP', emblem: 'picpay', supportsCreditCard: true, popular: true },
  { slug: 'pagbank', name: 'PagBank', shortName: 'PagBank', group: 'pj_maquininha', bgColor: '#00A859', fgColor: '#FFFFFF', accentColor: '#FFD600', monogram: 'PB', emblem: 'pagbank', supportsCreditCard: true, popular: true },

  // PJ, maquininhas e cooperativas
  { slug: 'stone', name: 'Stone', shortName: 'Stone', group: 'pj_maquininha', bgColor: '#00A868', fgColor: '#FFFFFF', monogram: 'ST', emblem: 'stone', supportsCreditCard: true, popular: true },
  { slug: 'infinitepay', name: 'InfinitePay', shortName: 'InfinitePay', group: 'pj_maquininha', bgColor: '#111827', fgColor: '#A3E635', monogram: '∞', emblem: 'infinitepay', supportsCreditCard: true, popular: true },
  { slug: 'cora', name: 'Cora PJ', shortName: 'Cora', group: 'pj_maquininha', bgColor: '#FE3E6D', fgColor: '#FFFFFF', monogram: 'C', emblem: 'cora', supportsCreditCard: true, popular: true },
  { slug: 'sumup', name: 'SumUp', shortName: 'SumUp', group: 'pj_maquininha', bgColor: '#0066FF', fgColor: '#FFFFFF', monogram: 'SU', emblem: 'sumup', supportsCreditCard: false },
  { slug: 'asaas', name: 'Asaas', shortName: 'Asaas', group: 'pj_maquininha', bgColor: '#0030B9', fgColor: '#FFFFFF', monogram: 'A', emblem: 'asaas', supportsCreditCard: false },
  { slug: 'sicredi', name: 'Sicredi', shortName: 'Sicredi', group: 'tradicional', bgColor: '#3FA110', fgColor: '#FFFFFF', monogram: 'SC', emblem: 'sicredi', supportsCreditCard: true },
  { slug: 'sicoob', name: 'Sicoob', shortName: 'Sicoob', group: 'tradicional', bgColor: '#003641', fgColor: '#7DB61C', monogram: 'SB', emblem: 'sicoob', supportsCreditCard: true },
  { slug: 'safra', name: 'Banco Safra', shortName: 'Safra', group: 'tradicional', bgColor: '#0A1F44', fgColor: '#D4B06A', monogram: 'S', emblem: 'safra', supportsCreditCard: true },
  { slug: 'banrisul', name: 'Banrisul', shortName: 'Banrisul', group: 'tradicional', bgColor: '#0054A6', fgColor: '#FFFFFF', monogram: 'BR', emblem: 'banrisul', supportsCreditCard: true },

  // Outros digitais e internacionais
  { slug: 'neon', name: 'Neon', shortName: 'Neon', group: 'digital', bgColor: '#00A4D3', fgColor: '#FFFFFF', monogram: 'N', emblem: 'neon', supportsCreditCard: true },
  { slug: 'will', name: 'Will Bank', shortName: 'Will', group: 'digital', bgColor: '#FFD900', fgColor: '#18181B', monogram: 'will', emblem: 'will', supportsCreditCard: true },
  { slug: 'next', name: 'Next', shortName: 'Next', group: 'digital', bgColor: '#00E65A', fgColor: '#111827', monogram: 'next', emblem: 'next', supportsCreditCard: true },
  { slug: 'original', name: 'Banco Original', shortName: 'Original', group: 'digital', bgColor: '#00A859', fgColor: '#FFFFFF', monogram: 'O', emblem: 'original', supportsCreditCard: true },
  { slug: 'wise', name: 'Wise', shortName: 'Wise', group: 'digital', bgColor: '#9FE870', fgColor: '#163300', monogram: 'W', emblem: 'wise', supportsCreditCard: false },
  { slug: 'nomad', name: 'Nomad', shortName: 'Nomad', group: 'digital', bgColor: '#111827', fgColor: '#FACC15', monogram: 'N', emblem: 'nomad', supportsCreditCard: true },
  { slug: 'binance', name: 'Binance', shortName: 'Binance', group: 'digital', bgColor: '#1E2329', fgColor: '#F0B90B', monogram: 'BN', emblem: 'binance', supportsCreditCard: false },

  // Benefícios
  { slug: 'ifood-beneficios', name: 'iFood Benefícios', shortName: 'iFood Benef.', group: 'beneficios', bgColor: '#EA1D2C', fgColor: '#FFFFFF', monogram: 'iF', emblem: 'ifood', supportsCreditCard: false },
  { slug: 'alelo', name: 'Alelo', shortName: 'Alelo', group: 'beneficios', bgColor: '#007934', fgColor: '#C5D900', monogram: 'Al', emblem: 'alelo', supportsCreditCard: false },
  { slug: 'pluxee', name: 'Pluxee (Sodexo)', shortName: 'Pluxee', group: 'beneficios', bgColor: '#221C35', fgColor: '#00EB5E', monogram: 'Px', emblem: 'pluxee', supportsCreditCard: false },
  { slug: 'ticket', name: 'Ticket', shortName: 'Ticket', group: 'beneficios', bgColor: '#E4002B', fgColor: '#FFFFFF', monogram: 'Tk', emblem: 'ticket', supportsCreditCard: false },
  { slug: 'vr', name: 'VR Benefícios', shortName: 'VR', group: 'beneficios', bgColor: '#00B140', fgColor: '#FFFFFF', monogram: 'VR', emblem: 'vr', supportsCreditCard: false },
  { slug: 'flash', name: 'Flash Benefícios', shortName: 'Flash', group: 'beneficios', bgColor: '#FF2A7A', fgColor: '#FFFFFF', monogram: 'Fl', emblem: 'flash', supportsCreditCard: false },
  { slug: 'caju', name: 'Caju', shortName: 'Caju', group: 'beneficios', bgColor: '#E63B2E', fgColor: '#FFFFFF', monogram: 'Cj', emblem: 'caju', supportsCreditCard: false },

  // Dinheiro em espécie e genérico
  { slug: 'caixa-fisico', name: 'Dinheiro / Caixa Físico', shortName: 'Dinheiro', group: 'dinheiro', bgColor: '#2F6F4E', fgColor: '#FFFFFF', monogram: 'R$', emblem: 'cash', supportsCreditCard: false, popular: true },
  { slug: 'outro', name: 'Outro banco / cartão', shortName: 'Outro', group: 'digital', bgColor: '#4B5563', fgColor: '#FFFFFF', monogram: 'BK', emblem: 'generic', supportsCreditCard: true },
];

export const BANK_BY_SLUG: Record<string, BankCatalogItem> = Object.fromEntries(
  BANK_CATALOG.map((b) => [b.slug, b]),
);

export function getBankInfo(slug: string | null | undefined): BankCatalogItem {
  if (!slug) return BANK_BY_SLUG.outro;
  return BANK_BY_SLUG[slug] ?? BANK_BY_SLUG.outro;
}

export const BANK_GROUP_LABELS: Record<BankGroup, string> = {
  tradicional: 'Bancos tradicionais',
  digital: 'Bancos digitais e carteiras',
  pj_maquininha: 'Contas PJ e maquininhas',
  beneficios: 'Vale e benefícios',
  dinheiro: 'Dinheiro em espécie',
};

import type { DatabaseSync } from 'node:sqlite';
import type { CategoryKind, CategoryScope, TxType } from '../../src/shared/types';
import { normalizeText } from '../../src/shared/format';

interface SeedCategory {
  slug: string;
  name: string;
  parentSlug?: string;
  kind: CategoryKind;
  scope: CategoryScope;
  icon: string;
  color: string;
  sort: number;
}

interface SeedRule {
  pattern: string;
  label: string;
  categorySlug: string;
  txType?: TxType | null;
  confidence?: number;
}

export const DEFAULT_CATEGORIES: SeedCategory[] = [
  // Despesas pessoais e compartilhadas
  { slug: 'moradia', name: 'Moradia', kind: 'despesa', scope: 'pessoal', icon: 'home', color: '#8b5e3c', sort: 10 },
  { slug: 'aluguel', name: 'Aluguel', parentSlug: 'moradia', kind: 'despesa', scope: 'pessoal', icon: 'home', color: '#8b5e3c', sort: 11 },
  { slug: 'energia', name: 'Energia elétrica', parentSlug: 'moradia', kind: 'despesa', scope: 'ambos', icon: 'zap', color: '#d97706', sort: 12 },
  { slug: 'gas', name: 'Água e gás', parentSlug: 'moradia', kind: 'despesa', scope: 'pessoal', icon: 'flame', color: '#ea580c', sort: 13 },
  { slug: 'internet-celular', name: 'Internet e celular', kind: 'despesa', scope: 'ambos', icon: 'wifi', color: '#2563eb', sort: 14 },
  { slug: 'mercado', name: 'Mercado', kind: 'despesa', scope: 'pessoal', icon: 'shopping-cart', color: '#16a34a', sort: 20 },
  { slug: 'restaurantes', name: 'Restaurantes e delivery', kind: 'despesa', scope: 'pessoal', icon: 'utensils', color: '#dc2626', sort: 25 },
  { slug: 'transporte', name: 'Transporte e apps', kind: 'despesa', scope: 'ambos', icon: 'car', color: '#4f46e5', sort: 30 },
  { slug: 'combustivel', name: 'Combustível', kind: 'despesa', scope: 'ambos', icon: 'car', color: '#b45309', sort: 32 },
  { slug: 'saude', name: 'Saúde e farmácia', kind: 'despesa', scope: 'pessoal', icon: 'pill', color: '#059669', sort: 35 },
  { slug: 'assinaturas', name: 'Assinaturas e serviços', kind: 'despesa', scope: 'ambos', icon: 'repeat', color: '#7c3aed', sort: 40 },
  { slug: 'compras-online', name: 'Compras online', kind: 'despesa', scope: 'ambos', icon: 'package', color: '#0284c7', sort: 45 },
  { slug: 'vestuario', name: 'Vestuário', kind: 'despesa', scope: 'pessoal', icon: 'shirt', color: '#db2777', sort: 50 },
  { slug: 'cuidados-pessoais', name: 'Cuidados pessoais', kind: 'despesa', scope: 'pessoal', icon: 'scissors', color: '#9333ea', sort: 52 },
  { slug: 'lazer', name: 'Lazer e eventos', kind: 'despesa', scope: 'pessoal', icon: 'ticket', color: '#e11d48', sort: 55 },
  { slug: 'jogos', name: 'Jogos', kind: 'despesa', scope: 'pessoal', icon: 'gamepad-2', color: '#4338ca', sort: 58 },
  { slug: 'pets', name: 'Pets', kind: 'despesa', scope: 'pessoal', icon: 'paw-print', color: '#a16207', sort: 60 },
  { slug: 'familia', name: 'Família', kind: 'despesa', scope: 'pessoal', icon: 'heart', color: '#be123c', sort: 65 },
  { slug: 'amigos', name: 'Amigos e presentes', kind: 'despesa', scope: 'pessoal', icon: 'users', color: '#0891b2', sort: 68 },

  // Despesas empresariais (PJ)
  { slug: 'pecas-insumos', name: 'Insumos e materiais', kind: 'despesa', scope: 'pj', icon: 'package', color: '#0f766e', sort: 70 },
  { slug: 'ferramentas-equipamentos', name: 'Ferramentas e equipamentos', kind: 'despesa', scope: 'pj', icon: 'wrench', color: '#334155', sort: 72 },
  { slug: 'despesas-pj', name: 'Despesas operacionais PJ', kind: 'despesa', scope: 'pj', icon: 'building-2', color: '#475569', sort: 74 },
  { slug: 'das-mei', name: 'DAS / MEI / Impostos PJ', kind: 'despesa', scope: 'pj', icon: 'landmark', color: '#991b1b', sort: 76 },
  { slug: 'taxas-maquininha', name: 'Taxas de maquininha', kind: 'despesa', scope: 'pj', icon: 'percent', color: '#b91c1c', sort: 78 },
  { slug: 'marketing', name: 'Marketing e anúncios', kind: 'despesa', scope: 'pj', icon: 'trending-up', color: '#0369a1', sort: 80 },

  // Impostos, tarifas e genéricas
  { slug: 'impostos', name: 'Impostos e tributos', kind: 'despesa', scope: 'ambos', icon: 'landmark', color: '#7f1d1d', sort: 85 },
  { slug: 'taxas-juros', name: 'Tarifas bancárias e juros', kind: 'despesa', scope: 'ambos', icon: 'percent', color: '#9a3412', sort: 88 },
  { slug: 'outros', name: 'Outros', kind: 'despesa', scope: 'ambos', icon: 'help', color: '#6b7280', sort: 99 },

  // Receitas
  { slug: 'salario', name: 'Salário', kind: 'receita', scope: 'pessoal', icon: 'briefcase', color: '#15803d', sort: 110 },
  { slug: 'retirada-prolabore', name: 'Retirada / Pró-labore', kind: 'receita', scope: 'ambos', icon: 'arrow-left-right', color: '#0f766e', sort: 115 },
  { slug: 'receita-servicos', name: 'Receita de serviços', kind: 'receita', scope: 'pj', icon: 'briefcase', color: '#166534', sort: 120 },
  { slug: 'fechamento-parceria', name: 'Contratos e parcerias', kind: 'receita', scope: 'pj', icon: 'receipt', color: '#047857', sort: 125 },
  { slug: 'renda', name: 'Outras receitas', kind: 'receita', scope: 'ambos', icon: 'banknote', color: '#2f6f4e', sort: 130 },
];

export const DEFAULT_RULES: SeedRule[] = [
  // Restaurantes e delivery
  { pattern: 'IFOOD', label: 'iFood', categorySlug: 'restaurantes' },
  { pattern: 'IFD', label: 'iFood', categorySlug: 'restaurantes' },
  { pattern: 'RAPPI', label: 'Rappi', categorySlug: 'restaurantes' },
  { pattern: 'AIQFOME', label: 'aiqfome', categorySlug: 'restaurantes' },
  { pattern: 'ZE DELIVERY', label: 'Zé Delivery', categorySlug: 'restaurantes' },
  { pattern: 'MCDONALDS', label: "McDonald's", categorySlug: 'restaurantes' },
  { pattern: 'BURGER KING', label: 'Burger King', categorySlug: 'restaurantes' },
  { pattern: 'SUBWAY', label: 'Subway', categorySlug: 'restaurantes' },
  { pattern: 'STARBUCKS', label: 'Starbucks', categorySlug: 'restaurantes' },
  { pattern: 'OUTBACK', label: 'Outback', categorySlug: 'restaurantes' },
  { pattern: 'PADARIA', label: 'Padaria', categorySlug: 'restaurantes' },
  { pattern: 'PIZZARIA', label: 'Pizzaria', categorySlug: 'restaurantes' },
  { pattern: 'LANCHONETE', label: 'Lanchonete', categorySlug: 'restaurantes' },
  { pattern: 'RESTAURANTE', label: 'Restaurante', categorySlug: 'restaurantes' },

  // Transporte e mobilidade
  { pattern: 'UBER', label: 'Uber', categorySlug: 'transporte' },
  { pattern: '99APP', label: '99', categorySlug: 'transporte' },
  { pattern: '99POP', label: '99', categorySlug: 'transporte' },
  { pattern: '99 TAXI', label: '99', categorySlug: 'transporte' },
  { pattern: '99 PAY', label: '99', categorySlug: 'transporte' },
  { pattern: 'SEM PARAR', label: 'Sem Parar', categorySlug: 'transporte' },
  { pattern: 'CONECTCAR', label: 'ConectCar', categorySlug: 'transporte' },
  { pattern: 'VELOE', label: 'Veloe', categorySlug: 'transporte' },
  { pattern: 'ESTACIONAMENTO', label: 'Estacionamento', categorySlug: 'transporte' },
  { pattern: 'BILHETE UNICO', label: 'Bilhete Único', categorySlug: 'transporte' },

  // Combustível
  { pattern: 'AUTO POSTO', label: 'Auto Posto', categorySlug: 'combustivel' },
  { pattern: 'POSTO', label: 'Posto de combustível', categorySlug: 'combustivel' },
  { pattern: 'SHELL', label: 'Shell', categorySlug: 'combustivel' },
  { pattern: 'IPIRANGA', label: 'Ipiranga', categorySlug: 'combustivel' },
  { pattern: 'PETROBRAS', label: 'Petrobras', categorySlug: 'combustivel' },
  { pattern: 'BR MANIA', label: 'BR Mania', categorySlug: 'combustivel' },

  // Mercado
  { pattern: 'CARREFOUR', label: 'Carrefour', categorySlug: 'mercado' },
  { pattern: 'ATACADAO', label: 'Atacadão', categorySlug: 'mercado' },
  { pattern: 'ASSAI', label: 'Assaí', categorySlug: 'mercado' },
  { pattern: 'PAO DE ACUCAR', label: 'Pão de Açúcar', categorySlug: 'mercado' },
  { pattern: 'EXTRA SUPERMERCADO', label: 'Extra', categorySlug: 'mercado' },
  { pattern: 'SUPERMERCADO', label: 'Supermercado', categorySlug: 'mercado' },
  { pattern: 'HIPERMERCADO', label: 'Hipermercado', categorySlug: 'mercado' },
  { pattern: 'HORTIFRUTI', label: 'Hortifruti', categorySlug: 'mercado' },
  { pattern: 'OXXO', label: 'OXXO', categorySlug: 'mercado' },
  { pattern: 'SAMS CLUB', label: "Sam's Club", categorySlug: 'mercado' },
  { pattern: 'ATACAREJO', label: 'Atacarejo', categorySlug: 'mercado' },
  { pattern: 'ACOUGUE', label: 'Açougue', categorySlug: 'mercado' },

  // Compras online
  { pattern: 'AMAZON', label: 'Amazon', categorySlug: 'compras-online' },
  { pattern: 'SHOPEE', label: 'Shopee', categorySlug: 'compras-online' },
  { pattern: 'MERCADO LIVRE', label: 'Mercado Livre', categorySlug: 'compras-online' },
  { pattern: 'MERCADOLIVRE', label: 'Mercado Livre', categorySlug: 'compras-online' },
  { pattern: 'MERCPAGO', label: 'Mercado Livre', categorySlug: 'compras-online' },
  { pattern: 'MAGAZINE LUIZA', label: 'Magalu', categorySlug: 'compras-online' },
  { pattern: 'MAGALU', label: 'Magalu', categorySlug: 'compras-online' },
  { pattern: 'CASAS BAHIA', label: 'Casas Bahia', categorySlug: 'compras-online' },
  { pattern: 'ALIEXPRESS', label: 'AliExpress', categorySlug: 'compras-online' },
  { pattern: 'SHEIN', label: 'Shein', categorySlug: 'compras-online' },
  { pattern: 'KABUM', label: 'KaBuM!', categorySlug: 'compras-online' },
  { pattern: 'PICHAU', label: 'Pichau', categorySlug: 'compras-online' },
  { pattern: 'TERABYTE', label: 'TerabyteShop', categorySlug: 'compras-online' },

  // Saúde e farmácia
  { pattern: 'DROGASIL', label: 'Drogasil', categorySlug: 'saude' },
  { pattern: 'DROGA RAIA', label: 'Droga Raia', categorySlug: 'saude' },
  { pattern: 'DROGARIA', label: 'Drogaria', categorySlug: 'saude' },
  { pattern: 'FARMACIA', label: 'Farmácia', categorySlug: 'saude' },
  { pattern: 'PACHECO', label: 'Drogarias Pacheco', categorySlug: 'saude' },
  { pattern: 'PAGUE MENOS', label: 'Pague Menos', categorySlug: 'saude' },
  { pattern: 'PANVEL', label: 'Panvel', categorySlug: 'saude' },
  { pattern: 'ULTRAFARMA', label: 'Ultrafarma', categorySlug: 'saude' },
  { pattern: 'UNIMED', label: 'Unimed', categorySlug: 'saude' },
  { pattern: 'AMIL', label: 'Amil', categorySlug: 'saude' },
  { pattern: 'SULAMERICA', label: 'SulAmérica', categorySlug: 'saude' },
  { pattern: 'LABORATORIO', label: 'Laboratório', categorySlug: 'saude' },

  // Pets
  { pattern: 'COBASI', label: 'Cobasi', categorySlug: 'pets' },
  { pattern: 'PETZ', label: 'Petz', categorySlug: 'pets' },
  { pattern: 'PETLOVE', label: 'Petlove', categorySlug: 'pets' },
  { pattern: 'VETERINAR', label: 'Veterinário', categorySlug: 'pets' },

  // Assinaturas e software
  { pattern: 'NETFLIX', label: 'Netflix', categorySlug: 'assinaturas' },
  { pattern: 'SPOTIFY', label: 'Spotify', categorySlug: 'assinaturas' },
  { pattern: 'YOUTUBE', label: 'YouTube', categorySlug: 'assinaturas' },
  { pattern: 'AMAZON PRIME', label: 'Amazon Prime', categorySlug: 'assinaturas' },
  { pattern: 'DISNEY', label: 'Disney+', categorySlug: 'assinaturas' },
  { pattern: 'GLOBOPLAY', label: 'Globoplay', categorySlug: 'assinaturas' },
  { pattern: 'HBO MAX', label: 'Max', categorySlug: 'assinaturas' },
  { pattern: 'OPENAI', label: 'OpenAI / ChatGPT', categorySlug: 'assinaturas' },
  { pattern: 'CHATGPT', label: 'OpenAI / ChatGPT', categorySlug: 'assinaturas' },
  { pattern: 'ANTHROPIC', label: 'Anthropic / Claude', categorySlug: 'assinaturas' },
  { pattern: 'GITHUB', label: 'GitHub', categorySlug: 'assinaturas' },
  { pattern: 'GOOGLE ONE', label: 'Google One', categorySlug: 'assinaturas' },
  { pattern: 'APPLE COM BILL', label: 'Apple', categorySlug: 'assinaturas' },
  { pattern: 'ICLOUD', label: 'iCloud', categorySlug: 'assinaturas' },
  { pattern: 'MICROSOFT', label: 'Microsoft', categorySlug: 'assinaturas' },
  { pattern: 'ADOBE', label: 'Adobe', categorySlug: 'assinaturas' },

  // Jogos
  { pattern: 'STEAM', label: 'Steam', categorySlug: 'jogos' },
  { pattern: 'STEAMPOWERED', label: 'Steam', categorySlug: 'jogos' },
  { pattern: 'PLAYSTATION', label: 'PlayStation', categorySlug: 'jogos' },
  { pattern: 'XBOX', label: 'Xbox', categorySlug: 'jogos' },
  { pattern: 'NINTENDO', label: 'Nintendo', categorySlug: 'jogos' },
  { pattern: 'EPIC GAMES', label: 'Epic Games', categorySlug: 'jogos' },
  { pattern: 'RIOT GAMES', label: 'Riot Games', categorySlug: 'jogos' },
  { pattern: 'NUUVEM', label: 'Nuuvem', categorySlug: 'jogos' },

  // Internet, energia e água/gás
  { pattern: 'VIVO', label: 'Vivo', categorySlug: 'internet-celular' },
  { pattern: 'CLARO', label: 'Claro', categorySlug: 'internet-celular' },
  { pattern: 'TIM CELULAR', label: 'TIM', categorySlug: 'internet-celular' },
  { pattern: 'OI FIBRA', label: 'Oi Fibra', categorySlug: 'internet-celular' },
  { pattern: 'STARLINK', label: 'Starlink', categorySlug: 'internet-celular' },
  { pattern: 'ENEL', label: 'Enel', categorySlug: 'energia' },
  { pattern: 'CPFL', label: 'CPFL', categorySlug: 'energia' },
  { pattern: 'CEMIG', label: 'Cemig', categorySlug: 'energia' },
  { pattern: 'COPEL', label: 'Copel', categorySlug: 'energia' },
  { pattern: 'NEOENERGIA', label: 'Neoenergia', categorySlug: 'energia' },
  { pattern: 'SABESP', label: 'Sabesp', categorySlug: 'gas' },
  { pattern: 'SANEPAR', label: 'Sanepar', categorySlug: 'gas' },
  { pattern: 'COMGAS', label: 'Comgás', categorySlug: 'gas' },
  { pattern: 'ULTRAGAZ', label: 'Ultragaz', categorySlug: 'gas' },

  // Vestuário, cuidados pessoais e lazer
  { pattern: 'RENNER', label: 'Renner', categorySlug: 'vestuario' },
  { pattern: 'RIACHUELO', label: 'Riachuelo', categorySlug: 'vestuario' },
  { pattern: 'CENTAURO', label: 'Centauro', categorySlug: 'vestuario' },
  { pattern: 'NETSHOES', label: 'Netshoes', categorySlug: 'vestuario' },
  { pattern: 'DECATHLON', label: 'Decathlon', categorySlug: 'vestuario' },
  { pattern: 'BARBEARIA', label: 'Barbearia', categorySlug: 'cuidados-pessoais' },
  { pattern: 'BOTICARIO', label: 'O Boticário', categorySlug: 'cuidados-pessoais' },
  { pattern: 'CINEMARK', label: 'Cinemark', categorySlug: 'lazer' },
  { pattern: 'CINEPOLIS', label: 'Cinépolis', categorySlug: 'lazer' },
  { pattern: 'SYMPLA', label: 'Sympla', categorySlug: 'lazer' },

  // PJ, impostos e tarifas
  { pattern: 'DAS MEI', label: 'DAS MEI', categorySlug: 'das-mei' },
  { pattern: 'PGMEI', label: 'DAS MEI', categorySlug: 'das-mei' },
  { pattern: 'SIMPLES NACIONAL', label: 'Simples Nacional', categorySlug: 'das-mei' },
  { pattern: 'DARF', label: 'DARF', categorySlug: 'impostos' },
  { pattern: 'TAXA MAQUININHA', label: 'Taxa maquininha', categorySlug: 'taxas-maquininha' },
  { pattern: 'META ADS', label: 'Meta Ads', categorySlug: 'marketing' },
  { pattern: 'GOOGLE ADS', label: 'Google Ads', categorySlug: 'marketing' },
  { pattern: 'IOF', label: 'IOF', categorySlug: 'taxas-juros' },
  { pattern: 'TARIFA BANCARIA', label: 'Tarifa bancária', categorySlug: 'taxas-juros' },
  { pattern: 'ANUIDADE', label: 'Anuidade', categorySlug: 'taxas-juros' },
];

export function seedDatabase(db: DatabaseSync): void {
  // 1. Seed categories idempotently (parent categories first, then child categories)
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (slug, name, parent_id, kind, scope, icon, color, sort)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const findCat = db.prepare(`SELECT id FROM categories WHERE slug = ?`);

  for (const cat of DEFAULT_CATEGORIES) {
    if (cat.parentSlug) continue;
    insertCat.run(cat.slug, cat.name, null, cat.kind, cat.scope, cat.icon, cat.color, cat.sort);
  }
  for (const cat of DEFAULT_CATEGORIES) {
    if (!cat.parentSlug) continue;
    const parent = findCat.get(cat.parentSlug) as { id: number } | undefined;
    insertCat.run(
      cat.slug,
      cat.name,
      parent ? parent.id : null,
      cat.kind,
      cat.scope,
      cat.icon,
      cat.color,
      cat.sort,
    );
  }

  // 2. Seed default Brazilian merchant rules only once per DB
  const seeded = db
    .prepare(`SELECT value FROM app_meta WHERE key = 'seed_rules_v1'`)
    .get() as { value: string } | undefined;

  if (!seeded) {
    const insertRule = db.prepare(`
      INSERT INTO rules (pattern, label, category_id, tx_type, force_review, confidence, note, source, hits)
      VALUES (?, ?, ?, ?, 0, ?, NULL, 'seed', 0)
    `);

    for (const rule of DEFAULT_RULES) {
      const cat = findCat.get(rule.categorySlug) as { id: number } | undefined;
      if (!cat) continue;
      const normPattern = normalizeText(rule.pattern);
      if (!normPattern) continue;
      insertRule.run(normPattern, rule.label, cat.id, rule.txType ?? null, rule.confidence ?? 0.9);
    }

    db.prepare(
      `INSERT INTO app_meta (key, value, updated_at) VALUES ('seed_rules_v1', '1', datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = datetime('now')`,
    ).run();
  }
}

// Auditoria automatizada de privacidade e higiene do repositório público do Friendo Finanças.
// Falha com código != 0 se encontrar arquivos sensíveis, caminhos locais, dados pessoais literais,
// integrações privadas ou resíduos de sistemas externos (ex.: OliverInfo Notas).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FORBIDDEN_PATTERNS = [
  { label: 'Referência residual ao sistema externo OliverInfo', re: /oliver[\s_-]?info/i },
  { label: 'Conector bancário privado Pluggy/mTLS Cora', re: /\b(pluggy_bindings|pluggy_sync_state|cora_bindings|cora_entry_links|sync-pluggy|sync-cora|Meu\s*Pluggy)\b/i },
  { label: 'Módulo privado antigo de cobrança/frellas', re: /\b(Meus\s+frellas|Cobrança\s+em\s+JPG|BILLING_RECEIVER)\b/i },
  { label: 'Caminho absoluto de usuário local Windows', re: /[A-Z]:[\\/]+Users[\\/]+[A-Za-z0-9._-]+/i },
  { label: 'Chave privada PEM/PKI', re: /-----BEGIN\s+(?:RSA\s+|EC\s+)?PRIVATE\s+KEY-----/ },
  { label: 'Token GitHub/API hardcoded', re: /\b(ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|ghu_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
];

const ALLOWED_MOCK_DOCUMENTS = new Set([
  '00000000000',
  '11122233344',
  '22233344455',
  '33344455566',
  '00000000000100',
  '12345678000190',
  '12345678000199',
  '98765432000110',
  '11222333000144',
]);

const FORBIDDEN_FILES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  'certificate.pem',
  'private-key.key',
  'api-token.txt',
  'financas.db',
  'financas.db-wal',
  'financas.db-shm',
]);

const FORBIDDEN_EXTENSIONS = new Set(['.db', '.sqlite', '.sqlite3', '.pem', '.key', '.p12', '.pfx']);
const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.html', '.yml', '.yaml', '.md', '.cmd', '.txt',
]);
const IGNORE_DIRS = new Set(['node_modules', '.git', 'release', 'dist-renderer', 'dist-electron']);
const SELF_FILE = path.resolve(__dirname, 'privacy-audit.mjs');

const findings = [];

function checkFormattedDocuments(relPath, content) {
  const cpfMatches = content.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g) || [];
  for (const m of cpfMatches) {
    const digits = m.replace(/\D/g, '');
    if (!ALLOWED_MOCK_DOCUMENTS.has(digits)) {
      findings.push({ file: relPath, issue: `CPF não-placeholder encontrado (${m})` });
    }
  }
  const cnpjMatches = content.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g) || [];
  for (const m of cnpjMatches) {
    const digits = m.replace(/\D/g, '');
    if (!ALLOWED_MOCK_DOCUMENTS.has(digits)) {
      findings.push({ file: relPath, issue: `CNPJ não-placeholder encontrado (${m})` });
    }
  }
}

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(rootDir, full);
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walk(full);
      continue;
    }
    if (path.resolve(full) === SELF_FILE) continue;
    const lower = entry.name.toLowerCase();
    const ext = path.extname(lower);
    if (FORBIDDEN_FILES.has(lower) || FORBIDDEN_EXTENSIONS.has(ext)) {
      findings.push({ file: rel, issue: `Arquivo sensível/banco proibido encontrado: ${entry.name}` });
      continue;
    }
    if (!TEXT_EXTENSIONS.has(ext)) continue;

    const content = fs.readFileSync(full, 'utf8');
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.re.test(content)) {
        findings.push({ file: rel, issue: `Match proibido: ${rule.label}` });
      }
    }
    checkFormattedDocuments(rel, content);
  }
}

walk(rootDir);

// Verifica também se não existe executável Portable na pasta release/
const releaseDir = path.join(rootDir, 'release');
if (fs.existsSync(releaseDir)) {
  for (const f of fs.readdirSync(releaseDir)) {
    if (/portable/i.test(f) && f.endsWith('.exe')) {
      findings.push({ file: `release/${f}`, issue: 'Executável Portable não deve existir (somente instalador NSIS)' });
    }
  }
}

if (findings.length > 0) {
  console.error('❌ AUDITORIA DE PRIVACIDADE E HIGIENE FALHOU:');
  for (const f of findings) {
    console.error(`  - ${f.file}: ${f.issue}`);
  }
  process.exit(1);
}

console.log('✅ Auditoria de privacidade e higiene aprovada: zero segredos, zero dados pessoais, zero conectores privados, zero resíduos externos.');

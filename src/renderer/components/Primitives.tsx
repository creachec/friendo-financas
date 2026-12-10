import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  CalendarDays,
  Car,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Flame,
  Gamepad2,
  HandCoins,
  Heart,
  HelpCircle,
  Home,
  Info,
  Landmark,
  List,
  Moon,
  Package,
  PawPrint,
  Pencil,
  Percent,
  Pill,
  Plus,
  Receipt,
  RefreshCw,
  Repeat,
  Scissors,
  ShieldCheck,
  Shirt,
  ShoppingCart,
  SlidersHorizontal,
  Sun,
  Target,
  Terminal,
  Ticket,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Utensils,
  Wallet,
  Wifi,
  Wrench,
  X,
  Zap,
} from 'lucide-react';

const ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  home: Home,
  list: List,
  target: Target,
  wallet: Wallet,
  bars: BarChart3,
  upload: Upload,
  eye: Eye,
  eyeOff: EyeOff,
  refresh: RefreshCw,
  check: Check,
  arrow: ChevronRight,
  back: ChevronLeft,
  plus: Plus,
  moon: Moon,
  sun: Sun,
  sliders: SlidersHorizontal,
  alert: AlertTriangle,
  clock: Clock,
  edit: Pencil,
  trash: Trash2,
  download: Download,
  close: X,
  info: Info,
  copy: Copy,
  terminal: Terminal,
  'credit-card': CreditCard,
  'building-2': Building2,
  briefcase: Briefcase,
  wrench: Wrench,
  bot: Bot,
  'calendar-days': CalendarDays,
  'circle-check': CheckCircle2,
  'hand-coins': HandCoins,
  'shopping-cart': ShoppingCart,
  receipt: Receipt,
  'shield-check': ShieldCheck,
  'trending-up': TrendingUp,
  'arrow-down-left': ArrowDownLeft,
  'arrow-up-right': ArrowUpRight,
  'arrow-left-right': ArrowLeftRight,
  banknote: Banknote,
  car: Car,
  flame: Flame,
  'gamepad-2': Gamepad2,
  heart: Heart,
  landmark: Landmark,
  package: Package,
  'paw-print': PawPrint,
  percent: Percent,
  pill: Pill,
  repeat: Repeat,
  scissors: Scissors,
  shirt: Shirt,
  ticket: Ticket,
  users: Users,
  utensils: Utensils,
  wifi: Wifi,
  zap: Zap,
  file: FileSpreadsheet,
  help: HelpCircle,
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const Cmp = ICONS[name] ?? Wallet;
  return <Cmp size={size} strokeWidth={1.6} aria-hidden="true" />;
}

export function Card({
  title,
  icon,
  aside,
  children,
  className = '',
}: {
  title?: ReactNode;
  icon?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || aside) && (
        <header className="card-head">
          {title && (
            <h2>
              {icon && (
                <span className="heading-icon">
                  <Icon name={icon} />
                </span>
              )}
              {title}
            </h2>
          )}
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

function defaultStatIcon(label: string): string {
  const s = label.toLocaleLowerCase('pt-BR');
  if (/cartão|limite|\bfaturas?\b/.test(s)) return 'credit-card';
  if (/benefício/.test(s)) return 'utensils';
  if (/gasto|saída|pagar|despesa/.test(s)) return 'arrow-up-right';
  if (/entrada|receber|receita|faturamento|lucro/.test(s)) return 'arrow-down-left';
  if (/parcela|empréstimo|dívida/.test(s)) return 'hand-coins';
  if (/retirada|pró-labore|variação/.test(s)) return 'arrow-left-right';
  if (/meta/.test(s)) return 'target';
  return 'wallet';
}

export function Stat({
  label,
  value,
  note,
  tone,
  icon,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: 'good' | 'bad' | 'warn';
  icon?: string;
}) {
  return (
    <div className="stat">
      <span className="stat-label">
        <span className="stat-icon">
          <Icon name={icon ?? defaultStatIcon(label)} size={16} />
        </span>
        {label}
      </span>
      <strong className={`stat-value money ${tone ?? ''}`}>{value}</strong>
      {note && <span className="stat-note">{note}</span>}
    </div>
  );
}

export function Row({
  lead,
  title,
  note,
  value,
  valueNote,
  tone,
  children,
  onClick,
  label,
}: {
  lead?: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  value?: ReactNode;
  valueNote?: ReactNode;
  tone?: string;
  children?: ReactNode;
  onClick?: () => void;
  label?: string;
}) {
  const body = (
    <>
      {lead}
      <span className="row-copy">
        <span className="row-title">{title}</span>
        {note && <span className="row-note">{note}</span>}
      </span>
      {(value !== undefined || valueNote) && (
        <span className="row-value">
          {value !== undefined && <b className={`money ${tone ?? ''}`}>{value}</b>}
          {valueNote && <small>{valueNote}</small>}
        </span>
      )}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="row row-button" onClick={onClick} aria-label={label}>
        {body}
        <span className="row-chevron">
          <Icon name="arrow" size={16} />
        </span>
      </button>
    );
  }
  return (
    <div className="row">
      {body}
      {children}
    </div>
  );
}

export function Tag({
  children,
  tone,
}: {
  children: ReactNode;
  tone?: 'warning' | 'danger' | 'good' | 'info' | 'pj' | 'pf';
}) {
  return <span className={`tag ${tone ?? ''}`}>{children}</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Meter({
  value,
  max,
  marker,
  tone,
  label,
}: {
  value: number;
  max: number;
  marker?: number;
  tone?: 'good' | 'warn' | 'over';
  label: string;
}) {
  const share = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
  return (
    <div className={`meter ${tone ?? ''}`} role="img" aria-label={label}>
      <span className="meter-fill" style={{ width: `${share * 100}%` }} />
      {marker !== undefined && (
        <span className="meter-marker" style={{ left: `${Math.min(Math.max(marker, 0), 1) * 100}%` }} />
      )}
    </div>
  );
}

const TAB_ICONS: Record<string, string> = {
  todos: 'list',
  calendario: 'calendar-days',
  revisar: 'alert',
  regras: 'sliders',
  mes: 'calendar-days',
  simular: 'shopping-cart',
  fixas: 'receipt',
  orcamento: 'wallet',
  metas: 'target',
  emprestimos: 'hand-coins',
  saldos: 'wallet',
  cartoes: 'credit-card',
  importar: 'upload',
  conferencia: 'circle-check',
  geral: 'sliders',
  perfil: 'users',
  codex: 'bot',
  atualizacoes: 'download',
  backup: 'shield-check',
};

export function Tabs({
  items,
  active,
  onChange,
  counts,
}: {
  items: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
  counts?: Record<string, number>;
}) {
  return (
    <nav className="tabs" aria-label="Abas desta seção">
      {items.map((item) => (
        <button
          type="button"
          key={item.id}
          className={item.id === active ? 'active' : ''}
          aria-current={item.id === active ? 'page' : undefined}
          onClick={() => onChange(item.id)}
        >
          <Icon name={TAB_ICONS[item.id] ?? 'list'} size={16} />
          {item.label}
          {!!counts?.[item.id] && <span className="tab-count">{counts[item.id]}</span>}
        </button>
      ))}
    </nav>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          type="button"
          key={option.id}
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? 'wide' : ''}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header className="modal-head">
        <h2>{title}</h2>
        <button type="button" className="ghost icon" aria-label="Fechar" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      className={armed ? 'danger-button' : 'ghost'}
      disabled={disabled}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

const CATEGORY_ICONS: Record<string, string> = {
  moradia: 'home',
  aluguel: 'home',
  energia: 'zap',
  gas: 'flame',
  'internet-celular': 'wifi',
  mercado: 'shopping-cart',
  restaurantes: 'utensils',
  transporte: 'car',
  combustivel: 'car',
  pets: 'paw-print',
  saude: 'pill',
  assinaturas: 'repeat',
  jogos: 'gamepad-2',
  'compras-online': 'package',
  vestuario: 'shirt',
  'cuidados-pessoais': 'scissors',
  lazer: 'ticket',
  familia: 'heart',
  amigos: 'users',
  impostos: 'landmark',
  'das-mei': 'landmark',
  'taxas-juros': 'percent',
  renda: 'banknote',
  salario: 'briefcase',
  'retirada-prolabore': 'arrow-left-right',
  'receita-servicos': 'briefcase',
  'receita-os': 'wrench',
  'fechamento-parceria': 'receipt',
  'pecas-insumos': 'package',
  'ferramentas-equipamentos': 'wrench',
  'despesas-pj': 'building-2',
  'taxas-maquininha': 'percent',
  marketing: 'trending-up',
  outros: 'help',
};

export function CategoryIcon({ slug, compact = false }: { slug?: string | null; compact?: boolean }) {
  return (
    <span className={compact ? 'category-icon compact' : 'category-icon'}>
      <Icon name={CATEGORY_ICONS[slug ?? 'outros'] ?? 'help'} size={compact ? 14 : 18} />
    </span>
  );
}

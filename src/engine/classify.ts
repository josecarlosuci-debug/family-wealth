// Reglas de clasificación de conceptos del Excel (conservan el nombre original en `originalLabel`).
import type { AssetClass, IncomeType, Liquidity, Scope, TxKind } from '../types';

export interface CatDef {
  key: string;
  name: string;
  kind: 'ingreso' | 'gasto';
  incomeType?: IncomeType;
  passive?: boolean;
  fixed?: boolean;
  essential?: boolean;
  color: string;
}

// Paleta: gastos en gama cálida/neutra, ingresos en verdes/azules.
export const CATEGORY_DEFS: CatDef[] = [
  // Ingresos
  { key: 'nomina', name: 'Nóminas', kind: 'ingreso', incomeType: 'salario', color: '#0f9d76' },
  { key: 'actividad', name: 'Actividad profesional', kind: 'ingreso', incomeType: 'actividad_profesional', color: '#14b8a6' },
  { key: 'complementos', name: 'Complementos salariales', kind: 'ingreso', incomeType: 'salario', color: '#22c55e' },
  { key: 'horas_extra', name: 'Horas extra / jefatura', kind: 'ingreso', incomeType: 'salario', color: '#65a30d' },
  { key: 'dividendos', name: 'Dividendos', kind: 'ingreso', incomeType: 'dividendos', passive: true, color: '#0284c7' },
  { key: 'intereses', name: 'Intereses', kind: 'ingreso', incomeType: 'intereses', passive: true, color: '#0ea5e9' },
  { key: 'devolucion_irpf', name: 'Devolución IRPF', kind: 'ingreso', incomeType: 'extraordinario', color: '#6366f1' },
  { key: 'ventas', name: 'Ventas de segunda mano', kind: 'ingreso', incomeType: 'extraordinario', color: '#8b5cf6' },
  { key: 'reembolsos', name: 'Reembolsos y devoluciones', kind: 'ingreso', incomeType: 'otros', color: '#a855f7' },
  { key: 'regalos_in', name: 'Regalos recibidos', kind: 'ingreso', incomeType: 'extraordinario', color: '#d946ef' },
  { key: 'otros_in', name: 'Otros ingresos', kind: 'ingreso', incomeType: 'otros', color: '#94a3b8' },
  // Gastos
  { key: 'vivienda', name: 'Vivienda (comunidad, IBI, seguro, alarma)', kind: 'gasto', fixed: true, essential: true, color: '#b45309' },
  { key: 'hogar', name: 'Hogar y equipamiento', kind: 'gasto', fixed: false, essential: false, color: '#d97706' },
  { key: 'suministros', name: 'Suministros (luz, gas, agua, telecom.)', kind: 'gasto', fixed: true, essential: true, color: '#f59e0b' },
  { key: 'alimentacion', name: 'Alimentación', kind: 'gasto', fixed: false, essential: true, color: '#ea580c' },
  { key: 'restauracion', name: 'Restauración', kind: 'gasto', fixed: false, essential: false, color: '#f97316' },
  { key: 'educacion', name: 'Educación (colegio)', kind: 'gasto', fixed: true, essential: true, color: '#dc2626' },
  { key: 'hijos', name: 'Hijos', kind: 'gasto', fixed: false, essential: true, color: '#ef4444' },
  { key: 'servicio_domestico', name: 'Limpieza y niñera', kind: 'gasto', fixed: true, essential: true, color: '#e11d48' },
  { key: 'salud_seguros', name: 'Salud y seguros personales', kind: 'gasto', fixed: true, essential: true, color: '#be123c' },
  { key: 'transporte', name: 'Vehículos y transporte', kind: 'gasto', fixed: false, essential: true, color: '#9f1239' },
  { key: 'viajes', name: 'Viajes y vacaciones', kind: 'gasto', fixed: false, essential: false, color: '#c026d3' },
  { key: 'ocio', name: 'Ocio y deporte', kind: 'gasto', fixed: false, essential: false, color: '#a21caf' },
  { key: 'suscripciones', name: 'Suscripciones digitales', kind: 'gasto', fixed: true, essential: false, color: '#7c3aed' },
  { key: 'compras', name: 'Compras personales y tecnología', kind: 'gasto', fixed: false, essential: false, color: '#9333ea' },
  { key: 'regalos', name: 'Regalos y celebraciones', kind: 'gasto', fixed: false, essential: false, color: '#db2777' },
  { key: 'profesional', name: 'Gastos profesionales', kind: 'gasto', fixed: true, essential: true, color: '#57534e' },
  { key: 'cuidado_personal', name: 'Cuidado personal', kind: 'gasto', fixed: false, essential: false, color: '#78716c' },
  { key: 'impuestos', name: 'Impuestos y gestorías', kind: 'gasto', fixed: false, essential: true, color: '#44403c' },
  { key: 'tarjetas', name: 'Tarjetas y pagos aplazados', kind: 'gasto', fixed: false, essential: false, color: '#a8a29e' },
  { key: 'otros', name: 'Otros gastos', kind: 'gasto', fixed: false, essential: false, color: '#64748b' },
  { key: 'intereses_deuda', name: 'Intereses de deuda', kind: 'gasto', fixed: true, essential: true, color: '#7f1d1d' },
];

export interface Classification {
  kind: TxKind;
  catKey?: string;
  extraordinary?: boolean;
  liabilityKey?: 'hipoteca' | 'prestamo_familiar';
  assetKey?: string;
  transferNote?: string;
  fromCommon?: boolean; // asignación de la bolsa común al ámbito personal
  member?: 'jc' | 'pareja';
}

export const normLabel = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** Regla serializable: [expresión regular sobre el concepto normalizado, clasificación]. */
export type RuleSpec = [string, Classification];

/**
 * Perfil de clasificación. Las reglas específicas de cada familia (nombres, centros de trabajo,
 * bienes) NO van en el código: se guardan en Ajustes (tabla settings) y viajan en la copia JSON.
 */
export interface ClassifierProfile {
  incomeFR: RuleSpec[];   // ingresos de la hoja común
  incomeJC: RuleSpec[];   // ingresos de la hoja personal
  savings: RuleSpec[];    // bloque «Ahorro / inversión»
  travel: string;         // conceptos de viaje
  expense: RuleSpec[];    // gastos
  categoryNames?: Record<string, string>;
  assets?: Record<string, { name: string; assetClass: AssetClass; scope: Scope; liquidity?: Liquidity }>;
}

export const GENERIC_PROFILE: ClassifierProfile = {
  incomeFR: [
    ['^nomina', { kind: 'ingreso', catKey: 'nomina' }],
    ['devoluci', { kind: 'ingreso', catKey: 'reembolsos', extraordinary: true }],
    ['regalo', { kind: 'ingreso', catKey: 'regalos_in', extraordinary: true }],
  ],
  incomeJC: [
    ['^resto nomina', { kind: 'transferencia', transferNote: 'Parte de la nómina asignada desde la hoja común', fromCommon: true }],
    ['dividendo', { kind: 'ingreso', catKey: 'dividendos', member: 'jc' }],
    ['interes', { kind: 'ingreso', catKey: 'intereses', member: 'jc' }],
    ['^renta', { kind: 'ingreso', catKey: 'devolucion_irpf', member: 'jc', extraordinary: true }],
    ['wallapop|vinted', { kind: 'ingreso', catKey: 'ventas', member: 'jc', extraordinary: true }],
    ['regalo', { kind: 'ingreso', catKey: 'regalos_in', member: 'jc', extraordinary: true }],
    ['devoluci', { kind: 'ingreso', catKey: 'reembolsos', member: 'jc', extraordinary: true }],
  ],
  savings: [],
  travel: 'vuelo|viaje|hotel|vacacion|escapada|alojamiento',
  expense: [
    ['^hipoteca', { kind: 'cuota_deuda', liabilityKey: 'hipoteca' }],
    ['prestamo familiar', { kind: 'cuota_deuda', liabilityKey: 'prestamo_familiar' }],
    ['colegio|guarderia', { kind: 'gasto', catKey: 'educacion' }],
    ['comunidad|ibi\\b|seguro casa|alarma|basura', { kind: 'gasto', catKey: 'vivienda' }],
    ['impuesto|notaria|gestoria', { kind: 'gasto', catKey: 'impuestos' }],
    ['^luz|^gas\\b|^agua|internet|movil|telefono', { kind: 'gasto', catKey: 'suministros' }],
    ['^compra |supermercado|mercadona|lidl|carrefour', { kind: 'gasto', catKey: 'alimentacion' }],
    ['comer|cenar|restaurante', { kind: 'gasto', catKey: 'restauracion' }],
    ['limpieza|ninera', { kind: 'gasto', catKey: 'servicio_domestico' }],
    ['seguro salud|seguro vida|farmacia|medico|dentista', { kind: 'gasto', catKey: 'salud_seguros' }],
    ['coche|gasolina|diesel|parking|taxi|uber|itv', { kind: 'gasto', catKey: 'transporte' }],
    ['netflix|hbo|disney|spotify|apple|suscripcion|youtube', { kind: 'gasto', catKey: 'suscripciones' }],
    ['cine|concierto|gimnasio|deporte', { kind: 'gasto', catKey: 'ocio' }],
    ['peluqueria', { kind: 'gasto', catKey: 'cuidado_personal' }],
    ['regalo|cumple|navidad', { kind: 'gasto', catKey: 'regalos' }],
    ['tarjeta|credito', { kind: 'gasto', catKey: 'tarjetas' }],
    ['amazon|ropa|libro', { kind: 'gasto', catKey: 'compras' }],
    ['cajero', { kind: 'gasto', catKey: 'otros' }],
  ],
};

type Rule = [RegExp, Classification];
interface Compiled { p: ClassifierProfile; incomeFR: Rule[]; incomeJC: Rule[]; savings: Rule[]; travel: RegExp; expense: Rule[] }
const compile = (p: ClassifierProfile): Compiled => {
  const c = (rs: RuleSpec[]): Rule[] => rs.map(([re, x]) => [new RegExp(re), x]);
  return { p, incomeFR: c(p.incomeFR), incomeJC: c(p.incomeJC), savings: c(p.savings), travel: new RegExp(p.travel || '(?!)'), expense: c(p.expense) };
};
let active = compile(GENERIC_PROFILE);
/** Activa el perfil guardado en Ajustes (o el genérico si no hay). */
export function setProfile(p?: ClassifierProfile | null) { active = compile(p ?? GENERIC_PROFILE); }
export const getProfile = () => active.p;

function apply(rules: Rule[], label: string): Classification | null {
  for (const [re, c] of rules) if (re.test(label)) return { ...c };
  return null;
}

export type Section = 'ingreso' | 'fijo' | 'variable' | 'ahorro';

export function classify(sheet: 'FR' | 'JC', section: Section, rawLabel: string): Classification {
  const l = normLabel(rawLabel);
  if (section === 'ingreso') {
    return apply(sheet === 'FR' ? active.incomeFR : active.incomeJC, l) ?? { kind: 'ingreso', catKey: 'otros_in', extraordinary: true, member: sheet === 'JC' ? 'jc' : undefined };
  }
  if (section === 'ahorro') return apply(active.savings, l) ?? { kind: 'inversion' };
  const c = active.travel.test(l) && !/parking|trayectos/.test(l)
    ? { kind: 'gasto' as const, catKey: 'viajes', extraordinary: section === 'fijo' }
    : apply(active.expense, l) ?? { kind: 'gasto' as const, catKey: 'otros' };
  if (/^otros|otras compras|otros gastos/.test(l) && c.catKey !== 'viajes') c.catKey = 'otros';
  return c;
}

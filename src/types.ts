// Modelo de datos de Family Wealth.
// Regla general: un valor ausente es `null` (no disponible), nunca 0.

export type ID = string;

/** Ámbito patrimonial: común (familia) o personal del titular. El nombre visible sale de Ajustes › Miembros. */
export type Scope = 'comun' | 'jc';
export const SCOPE_LABEL: Record<Scope, string> = { comun: 'Común', jc: 'Titular' };
/** Nombre de la pareja (copropietaria), para textos de ayuda. */
export const NAMES = { pareja: 'Pareja' };
export type ISODate = string; // YYYY-MM-DD

export interface Member {
  id: ID;
  name: string;
  role: 'adulto' | 'hijo' | 'otro';
}

export type AccountType =
  | 'corriente' | 'remunerada' | 'deposito' | 'tarjeta' | 'efectivo' | 'inversion' | 'otra';

export interface Account {
  id: ID;
  name: string;
  institution?: string;
  type: AccountType;
  ownerIds: ID[]; // titularidad (vacío = familiar)
  archived?: boolean;
}

/**
 * Naturaleza económica de un movimiento. Es la clave de la integridad financiera:
 * - ingreso / gasto: afectan al resultado (ahorro).
 * - transferencia: entre cuentas propias; no es ingreso ni gasto.
 * - amortizacion: pago de principal de deuda; salida de tesorería, NO gasto.
 * - interes_deuda: coste financiero; SÍ es gasto.
 * - inversion / desinversion: aportación o retirada de capital a activos; no es gasto ni ingreso.
 */
export type TxKind =
  | 'ingreso' | 'gasto' | 'transferencia' | 'amortizacion' | 'interes_deuda' | 'cuota_deuda'
  | 'inversion' | 'desinversion' | 'compra_activo';
// cuota_deuda: pago de deuda aún sin desglosar; el motor lo separa en principal e intereses
// con el cuadro de amortización del pasivo vinculado, si existe.
// compra_activo: adquisición de un bien (p. ej. vehículo); no es gasto, aumenta activos.

export type IncomeType =
  | 'salario' | 'actividad_profesional' | 'extraordinario' | 'dividendos' | 'intereses' | 'rentas_inmobiliarias' | 'otros';

export interface Category {
  id: ID;
  name: string;
  parentId?: ID; // subcategoría
  kind: 'ingreso' | 'gasto';
  incomeType?: IncomeType; // solo ingresos
  passive?: boolean;       // ingreso pasivo
  fixed?: boolean;         // gasto fijo vs variable
  essential?: boolean;     // esencial vs discrecional
  color?: string;
  sourceName?: string;     // nombre original en el Excel
}

export interface Transaction {
  id: ID;
  date: ISODate;
  amount: number;          // siempre positivo; el signo lo da `kind`
  kind: TxKind;
  concept: string;
  categoryId?: ID;
  accountId?: ID;
  toAccountId?: ID;        // transferencias
  counterScope?: Scope;    // transferencia entre ámbitos: ámbito de origen del dinero
  scope: Scope;            // común o personal
  memberId?: ID;           // perceptor / beneficiario (opcional)
  liabilityId?: ID;        // amortizacion / interes_deuda
  assetId?: ID;            // inversion / desinversion
  recurring?: boolean;
  extraordinary?: boolean;
  notes?: string;
  source?: 'manual' | 'import' | 'recurrente';
  originalLabel?: string;   // texto original del Excel
  origin?: string;          // hoja/celda de origen
  importBatchId?: ID;
  fingerprint?: string;    // anti-duplicados en importación
  projected?: boolean;     // previsión, no dato real
  edited?: boolean;        // modificado a mano tras importar (la reimportación no lo pisa)
}

export type AssetClass =
  | 'vivienda_habitual' | 'inmueble' | 'vehiculo' | 'bien_valor'
  | 'cuenta_corriente' | 'cuenta_remunerada' | 'deposito'
  | 'acciones' | 'etf' | 'fondos' | 'renta_fija' | 'plan_pensiones'
  | 'metales' | 'inversion_alternativa' | 'otro';

export type AssetGroup = 'financiero' | 'inmobiliario' | 'uso_personal';
export type Liquidity = 'inmediata' | 'alta' | 'media' | 'baja' | 'iliquido';

export interface Asset {
  id: ID;
  name: string;
  assetClass: AssetClass;
  scope: Scope;
  ownerIds: ID[];
  estimateSource?: string; // p. ej. «Estimación del banco»
  importKey?: string;      // identidad estable al reimportar
  ownershipShare?: number; // parte del titular (0-1) en bienes en copropiedad, p. ej. 0,5
  institution?: string;
  acquisitionDate?: ISODate;
  acquisitionValue?: number | null;
  liquidity: Liquidity;
  incomeGenerating: boolean;
  accountId?: ID; // si refleja una cuenta
  notes?: string;
  archived?: boolean;
}

/** Valoración puntual de un activo (histórico). El valor actual es la última. */
export interface Valuation {
  id: ID;
  assetId: ID;
  date: ISODate;
  value: number;
  source?: 'manual' | 'import';
  estimate?: boolean;       // valor estimado (no cotizado/tasado)
  note?: string;
}

export type LiabilityType = 'hipoteca' | 'prestamo_personal' | 'financiacion_vehiculo' | 'tarjeta' | 'otra';
export type RateType = 'fijo' | 'variable' | 'mixto';

export interface Liability {
  id: ID;
  name: string;
  type: LiabilityType;
  lender?: string;
  scope: Scope;
  ownerIds: ID[];
  assumptions?: string;      // supuestos usados si faltan condiciones
  ownershipShare?: number;   // parte del titular (0-1) en deudas compartidas
  initialAmount: number | null;
  startDate: ISODate | null;
  termMonths: number | null;
  annualRate: number | null;        // % nominal anual vigente
  rateType: RateType;
  monthlyPayment?: number | null; // si null se calcula (sistema francés)
  incomplete?: boolean;      // faltan condiciones del préstamo
  securedAssetId?: ID;       // garantía (LTV)
  archived?: boolean;
}

/** Saldo pendiente real observado (corrige deriva frente al cuadro teórico). */
export interface LiabilityBalance {
  id: ID;
  liabilityId: ID;
  date: ISODate;
  outstanding: number;
}

export interface Budget {
  id: ID;
  year: number;
  month: number | null; // null = presupuesto anual
  categoryId: ID;
  scope: Scope;
  amount: number;
}

export interface PlannedExpense {
  id: ID;
  date: ISODate;
  concept: string;
  amount: number;
  categoryId?: ID;
}

export type GoalType =
  | 'emergencia' | 'jubilacion' | 'independencia' | 'educacion' | 'vehiculo' | 'viajes'
  | 'amortizacion' | 'inversion' | 'patrimonio' | 'otro';

export interface Goal {
  id: ID;
  name: string;
  type: GoalType;
  scope: Scope;
  target: number;
  targetDate?: ISODate;
  monthlyContribution?: number | null;
  linkedAssetIds: ID[];      // el acumulado se calcula desde estos activos
  manualAccumulated?: number | null;
  startDate: ISODate;
}

export interface Recurring {
  id: ID;
  concept: string;
  amount: number;
  kind: TxKind;
  categoryId?: ID;
  accountId?: ID;
  dayOfMonth: number;
  frequency: 'mensual' | 'trimestral' | 'semestral' | 'anual';
  startMonth: number; // 1-12, para frecuencias no mensuales
  active: boolean;
  scope?: Scope;
}

/** Instantánea patrimonial congelada (cierre de mes). */
export interface Snapshot {
  id: ID;
  date: ISODate;
  note?: string;
  assets: number;
  liabilities: number;
  netWorth: number;
  liquid: number;
  financial: number;
  realEstate: number;
  detail: { assetId?: ID; liabilityId?: ID; value: number }[];
}

export interface AuditEntry {
  id?: number;
  ts: string;
  table: string;
  action: 'create' | 'update' | 'delete' | 'import' | 'restore' | 'wipe';
  recordId?: string;
  summary: string;
}

export interface ImportBatch {
  id: ID;
  ts: string;
  fileName: string;
  rows: number;
  imported: number;
  duplicates: number;
}

export interface Thresholds {
  savingsRateMin: number;      // %
  debtToAssetsMax: number;     // %
  debtServiceMax: number;      // %
  autonomyMonthsMin: number;
  fixedCostsMax: number;       // %
  ltvMax: number;              // %
}

export interface Settings {
  id: 'settings';
  theme: 'light' | 'dark' | 'system';
  applyOwnership?: boolean; // balance según titularidad (por defecto, sí)
  classifierProfile?: import('./engine/classify').ClassifierProfile; // reglas propias para importar el Excel
  thresholds: Thresholds;
}

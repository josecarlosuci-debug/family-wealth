// Motor de cálculo centralizado: todas las pantallas leen de aquí para que las cifras cuadren.
import type {
  Asset, AssetClass, AssetGroup, Budget, Category, Goal, Liability, LiabilityBalance, Member, Scope,
  Settings, Snapshot, Transaction, Valuation, PlannedExpense, Recurring,
} from '../types';
import { lastDay, ym, ymAdd, ymRange, type YM } from '../lib/format';
import { liabilitySchedule, type ScheduleRow } from './loan';

export type ScopeFilter = 'todo' | Scope;

export interface Data {
  transactions: Transaction[];
  categories: Category[];
  assets: Asset[];
  valuations: Valuation[];
  liabilities: Liability[];
  liabilityBalances: LiabilityBalance[];
  budgets: Budget[];
  goals: Goal[];
  members: Member[];
  snapshots: Snapshot[];
  plannedExpenses: PlannedExpense[];
  recurring: Recurring[];
  settings?: Settings;
}

export const ASSET_GROUP: Record<AssetClass, AssetGroup> = {
  vivienda_habitual: 'inmobiliario', inmueble: 'inmobiliario', vehiculo: 'uso_personal', bien_valor: 'uso_personal',
  cuenta_corriente: 'financiero', cuenta_remunerada: 'financiero', deposito: 'financiero', acciones: 'financiero',
  etf: 'financiero', fondos: 'financiero', renta_fija: 'financiero', plan_pensiones: 'financiero', metales: 'financiero',
  inversion_alternativa: 'financiero', otro: 'uso_personal',
};
export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  vivienda_habitual: 'Vivienda habitual', inmueble: 'Otros inmuebles', vehiculo: 'Vehículos', bien_valor: 'Bienes de valor',
  cuenta_corriente: 'Cuentas corrientes', cuenta_remunerada: 'Cuentas remuneradas', deposito: 'Depósitos', acciones: 'Acciones',
  etf: 'ETF', fondos: 'Fondos de inversión', renta_fija: 'Renta fija', plan_pensiones: 'Planes de pensiones',
  metales: 'Oro y metales', inversion_alternativa: 'Inversión alternativa', otro: 'Otros activos',
};
export const LIQUID_CLASSES: AssetClass[] = ['cuenta_corriente', 'cuenta_remunerada', 'deposito'];

export interface MonthFlow {
  month: YM;
  income: number;
  expense: number;          // consumo + intereses de deuda
  interest: number;
  principal: number;        // amortización (no gasto)
  debtUnsplit: number;      // cuotas sin desglosar
  invest: number;
  disinvest: number;
  assetPurchase: number;
  transfers: number;
  internalIn: number;       // asignaciones recibidas de otro ámbito (solo vistas parciales)
  internalOut: number;      // asignaciones entregadas a otro ámbito
  passive: number;
  fixed: number;
  variable: number;
  essential: number;
  discretionary: number;
  extraordinary: number;
  byCat: Record<string, number>;
  incomeByCat: Record<string, number>;
  incomeByMember: Record<string, number>;
  byScope: Record<Scope, { income: number; expense: number }>;
  txCount: number;
}

const emptyFlow = (month: YM): MonthFlow => ({
  month, income: 0, expense: 0, interest: 0, principal: 0, debtUnsplit: 0, invest: 0, disinvest: 0, assetPurchase: 0,
  transfers: 0, internalIn: 0, internalOut: 0, passive: 0, fixed: 0, variable: 0, essential: 0, discretionary: 0, extraordinary: 0, byCat: {},
  incomeByCat: {}, incomeByMember: {}, byScope: { comun: { income: 0, expense: 0 }, jc: { income: 0, expense: 0 } }, txCount: 0,
});

/** Ahorro neto. En vistas parciales incluye las asignaciones internas entre ámbitos (en «Todo» se anulan). */
export const savings = (f: MonthFlow) => f.income + f.internalIn - f.internalOut - f.expense;
/** Recursos del periodo: ingresos propios + asignaciones recibidas de otro ámbito. */
export const inflow = (f: MonthFlow) => f.income + f.internalIn;
export const debtService = (f: MonthFlow) => f.interest + f.principal + f.debtUnsplit;
export const cashflow = (f: MonthFlow) => savings(f) - f.principal - f.debtUnsplit - f.assetPurchase;

export interface WealthAt {
  month: YM;
  assets: number;
  liabilities: number;
  liabilitiesIncomplete: string[]; // nombres de pasivos sin saldo conocido
  net: number;
  liquid: number;
  financial: number;
  realEstate: number;
  personalUse: number;
  byAsset: { asset: Asset; value: number; date: string; stale: boolean; estimate: boolean }[];
  byLiability: { liability: Liability; outstanding: number | null; source: 'observado' | 'cuadro' | 'sin dato' }[];
  byClass: Record<string, number>;
  realEstateDebt: number;
  hasData: boolean;
  missingRealAssets: string[]; // activos no financieros sin valoración a esa fecha
  backfilledAssets: string[];  // inmuebles valorados con una tasación posterior (estimación)
}

export class Model {
  readonly flows = new Map<YM, MonthFlow>();
  readonly months: YM[] = [];
  readonly wealthMonths: YM[] = [];
  readonly cats = new Map<string, Category>();
  readonly schedules = new Map<string, ScheduleRow[] | null>();
  readonly unsplitDebt = new Set<string>();
  private valsByAsset = new Map<string, Valuation[]>();
  private balByLiab = new Map<string, LiabilityBalance[]>();
  private wealthCache = new Map<YM, WealthAt>();

  constructor(readonly d: Data, readonly scope: ScopeFilter) {
    for (const c of d.categories) this.cats.set(c.id, c);
    for (const l of d.liabilities) this.schedules.set(l.id, liabilitySchedule(l));
    for (const v of d.valuations) {
      if (!this.valsByAsset.has(v.assetId)) this.valsByAsset.set(v.assetId, []);
      this.valsByAsset.get(v.assetId)!.push(v);
    }
    for (const arr of this.valsByAsset.values()) arr.sort((a, b) => a.date.localeCompare(b.date));
    for (const b of d.liabilityBalances) {
      if (!this.balByLiab.has(b.liabilityId)) this.balByLiab.set(b.liabilityId, []);
      this.balByLiab.get(b.liabilityId)!.push(b);
    }
    for (const arr of this.balByLiab.values()) arr.sort((a, b) => a.date.localeCompare(b.date));
    this.computeFlows();
    const vm = new Set<YM>();
    for (const a of this.assets()) for (const v of this.valsByAsset.get(a.id) ?? []) vm.add(ym(v.date));
    this.wealthMonths.push(...[...vm].sort());
  }

  /** Factor de titularidad: parte que corresponde a la unidad analizada en bienes compartidos con terceros. */
  share = (x: { ownershipShare?: number }) => (this.d.settings?.applyOwnership === false || x.ownershipShare == null ? 1 : x.ownershipShare);
  inScope = (s: Scope | undefined) => this.scope === 'todo' || (s ?? 'comun') === this.scope;
  assets = () => this.d.assets.filter((a) => this.inScope(a.scope) && !a.archived);
  liabilities = () => this.d.liabilities.filter((l) => this.inScope(l.scope) && !l.archived);
  transactions = () => this.d.transactions.filter((t) => this.inScope(t.scope) && !t.projected);
  cat = (id?: string) => (id ? this.cats.get(id) : undefined);
  catName = (id?: string) => this.cat(id)?.name ?? 'Sin categoría';

  /** Separa una cuota de deuda en principal e intereses. */
  splitDebt(t: Transaction): { interest: number; principal: number } | null {
    const l = this.d.liabilities.find((x) => x.id === t.liabilityId);
    if (!l) return null;
    if (l.annualRate === 0) return { interest: 0, principal: t.amount };
    const sch = this.schedules.get(l.id);
    if (!sch) return null;
    const row = sch.find((r) => r.month === ym(t.date));
    if (!row) return null;
    const interest = Math.min(row.interest, t.amount);
    return { interest, principal: t.amount - interest };
  }

  private computeFlows() {
    // Asignaciones entre ámbitos (p. ej. común → personal): solo cuentan en vistas parciales.
    if (this.scope !== 'todo') {
      for (const t of this.d.transactions) {
        if (t.kind !== 'transferencia' || !t.counterScope || t.counterScope === t.scope || t.projected) continue;
        const m = ym(t.date);
        if (t.scope === this.scope) { if (!this.flows.has(m)) this.flows.set(m, emptyFlow(m)); this.flows.get(m)!.internalIn += t.amount; }
        else if (t.counterScope === this.scope) { if (!this.flows.has(m)) this.flows.set(m, emptyFlow(m)); this.flows.get(m)!.internalOut += t.amount; }
      }
    }
    for (const t of this.transactions()) {
      const m = ym(t.date);
      if (!this.flows.has(m)) this.flows.set(m, emptyFlow(m));
      const f = this.flows.get(m)!;
      f.txCount++;
      const c = this.cat(t.categoryId);
      const sc = t.scope ?? 'comun';
      const addExpense = (amt: number, catId: string | undefined, cc?: Category) => {
        f.expense += amt;
        f.byScope[sc].expense += amt;
        const key = catId ?? '_sin';
        f.byCat[key] = (f.byCat[key] ?? 0) + amt;
        if (cc?.fixed) f.fixed += amt; else f.variable += amt;
        if (cc?.essential) f.essential += amt; else f.discretionary += amt;
        if (t.extraordinary) f.extraordinary += amt;
      };
      switch (t.kind) {
        case 'ingreso': {
          f.income += t.amount;
          f.byScope[sc].income += t.amount;
          const key = t.categoryId ?? '_sin';
          f.incomeByCat[key] = (f.incomeByCat[key] ?? 0) + t.amount;
          const mk = t.memberId ?? (sc === 'jc' ? 'jc' : 'comun');
          f.incomeByMember[mk] = (f.incomeByMember[mk] ?? 0) + t.amount;
          if (c?.passive) f.passive += t.amount;
          break;
        }
        case 'gasto': addExpense(t.amount, t.categoryId, c); break;
        case 'interes_deuda': f.interest += t.amount; addExpense(t.amount, t.categoryId ?? '_intereses', { fixed: true, essential: true } as Category); break;
        case 'amortizacion': f.principal += t.amount; break;
        case 'cuota_deuda': {
          const s = this.splitDebt(t);
          if (s) {
            f.principal += s.principal;
            f.interest += s.interest;
            if (s.interest > 0) addExpense(s.interest, '_intereses', { fixed: true, essential: true } as Category);
          } else {
            f.debtUnsplit += t.amount;
            if (t.liabilityId) this.unsplitDebt.add(t.liabilityId);
          }
          break;
        }
        case 'inversion': f.invest += t.amount; break;
        case 'desinversion': f.disinvest += t.amount; break;
        case 'compra_activo': f.assetPurchase += t.amount; break;
        case 'transferencia': f.transfers += t.amount; break;
      }
    }
    this.months.push(...[...this.flows.keys()].sort());
  }

  flow(m: YM): MonthFlow | null { return this.flows.get(m) ?? null; }

  /** Suma de flujos de un conjunto de meses (null si ninguno tiene datos). */
  sumFlows(months: YM[]): MonthFlow | null {
    const fs = months.map((m) => this.flows.get(m)).filter(Boolean) as MonthFlow[];
    if (!fs.length) return null;
    const out = emptyFlow(months[months.length - 1]);
    for (const f of fs) {
      for (const k of ['income', 'expense', 'interest', 'principal', 'debtUnsplit', 'invest', 'disinvest', 'assetPurchase', 'transfers', 'internalIn', 'internalOut', 'passive', 'fixed', 'variable', 'essential', 'discretionary', 'extraordinary', 'txCount'] as const)
        (out[k] as number) += f[k];
      for (const [k, v] of Object.entries(f.byCat)) out.byCat[k] = (out.byCat[k] ?? 0) + v;
      for (const [k, v] of Object.entries(f.incomeByCat)) out.incomeByCat[k] = (out.incomeByCat[k] ?? 0) + v;
      for (const [k, v] of Object.entries(f.incomeByMember)) out.incomeByMember[k] = (out.incomeByMember[k] ?? 0) + v;
      for (const s of ['comun', 'jc'] as const) { out.byScope[s].income += f.byScope[s].income; out.byScope[s].expense += f.byScope[s].expense; }
    }
    return out;
  }
  yearMonths = (y: number) => this.months.filter((m) => m.startsWith(String(y)));
  lastN = (m: YM, n: number) => ymRange(ymAdd(m, -(n - 1)), m).filter((x) => this.flows.has(x));

  /* ------------- Patrimonio ------------- */

  assetValueAt(a: Asset, m: YM): { value: number; date: string; stale: boolean; estimate: boolean; backfilled?: boolean } | null {
    const end = lastDay(m);
    const vals = this.valsByAsset.get(a.id);
    if (!vals?.length) return null;
    let found: Valuation | null = null;
    for (const v of vals) { if (v.date <= end) found = v; else break; }
    if (!found) {
      // Inmuebles: se tasan rara vez. Antes de la primera tasación se usa esa misma tasación (marcada como
      // estimación), para que la evolución del patrimonio refleje ahorro y deuda, no una revalorización inventada.
      if (ASSET_GROUP[a.assetClass] !== 'inmobiliario' || (a.acquisitionDate && a.acquisitionDate > end)) return null;
      return { value: vals[0].value, date: vals[0].date, stale: false, estimate: true, backfilled: true };
    }
    const staleMonths = (Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))) - (Number(found.date.slice(0, 4)) * 12 + Number(found.date.slice(5, 7)));
    return { value: found.value, date: found.date, stale: staleMonths > 2, estimate: !!found.estimate };
  }

  liabilityAt(l: Liability, m: YM): { outstanding: number | null; source: 'observado' | 'cuadro' | 'sin dato' } {
    const end = lastDay(m);
    if (l.startDate && l.startDate > end) return { outstanding: 0, source: 'cuadro' };
    const sch = this.schedules.get(l.id);
    const obs = (this.balByLiab.get(l.id) ?? []).filter((b) => b.date <= end).at(-1);
    if (obs) {
      if (!sch) return { outstanding: obs.outstanding, source: 'observado' };
      // Ancla el cuadro al saldo observado y descuenta el principal teórico posterior.
      const after = sch.filter((r) => r.month > ym(obs.date) && r.month <= m).reduce((s, r) => s + r.principal + r.extra, 0);
      return { outstanding: Math.max(obs.outstanding - after, 0), source: after ? 'cuadro' : 'observado' };
    }
    if (sch) {
      const row = sch.filter((r) => r.month <= m).at(-1);
      return { outstanding: row ? row.balance : l.initialAmount, source: 'cuadro' };
    }
    return { outstanding: null, source: 'sin dato' };
  }

  wealth(m: YM): WealthAt {
    const cached = this.wealthCache.get(m);
    if (cached) return cached;
    const byAsset: WealthAt['byAsset'] = [];
    const byClass: Record<string, number> = {};
    let assets = 0, liquid = 0, financial = 0, realEstate = 0, personalUse = 0;
    for (const a of this.assets()) {
      if (a.acquisitionDate && a.acquisitionDate > lastDay(m)) continue;
      const raw = this.assetValueAt(a, m);
      if (!raw) continue;
      const v = { ...raw, value: raw.value * this.share(a) };
      byAsset.push({ asset: a, ...v });
      assets += v.value;
      byClass[a.assetClass] = (byClass[a.assetClass] ?? 0) + v.value;
      const g = ASSET_GROUP[a.assetClass];
      if (g === 'financiero') financial += v.value;
      if (g === 'inmobiliario') realEstate += v.value;
      if (g === 'uso_personal') personalUse += v.value;
      if (LIQUID_CLASSES.includes(a.assetClass) || a.liquidity === 'inmediata') liquid += v.value;
    }
    const missingRealAssets = this.assets()
      .filter((a) => ASSET_GROUP[a.assetClass] !== 'financiero' && !(a.acquisitionDate && a.acquisitionDate > lastDay(m)) && !byAsset.some((b) => b.asset.id === a.id))
      .map((a) => a.name);
    const byLiability: WealthAt['byLiability'] = [];
    let liabilities = 0, realEstateDebt = 0;
    const incomplete: string[] = [];
    for (const l of this.liabilities()) {
      const r0 = this.liabilityAt(l, m);
      const r = { ...r0, outstanding: r0.outstanding == null ? null : r0.outstanding * this.share(l) };
      byLiability.push({ liability: l, ...r });
      if (r.outstanding == null) incomplete.push(l.name);
      else {
        liabilities += r.outstanding;
        const sec = this.d.assets.find((a) => a.id === l.securedAssetId);
        if (sec && ASSET_GROUP[sec.assetClass] === 'inmobiliario') realEstateDebt += r.outstanding;
      }
    }
    const w: WealthAt = {
      month: m, assets, liabilities, liabilitiesIncomplete: incomplete, net: assets - liabilities, liquid, financial, realEstate,
      personalUse, byAsset, byLiability, byClass, realEstateDebt, hasData: byAsset.length > 0, missingRealAssets,
      backfilledAssets: byAsset.filter((b) => (b as { backfilled?: boolean }).backfilled).map((b) => b.asset.name),
    };
    this.wealthCache.set(m, w);
    return w;
  }

  /** Capital aportado neto a un activo en un rango de meses (aportaciones − retiradas registradas). */
  contributions(assetId: string, from: YM, to: YM): number {
    return this.d.transactions
      .filter((t) => t.assetId === assetId && ym(t.date) >= from && ym(t.date) <= to)
      .reduce((s, t) => s + (t.kind === 'inversion' || t.kind === 'compra_activo' ? t.amount : t.kind === 'desinversion' ? -t.amount : 0), 0);
  }

  /**
   * Meses en que el valor de un activo salta (±20 % y > 500 €) sin aportación/retirada registrada:
   * indica traspasos no anotados, que impiden calcular la rentabilidad con rigor.
   */
  unrecordedFlowMonths(assetId: string, from: YM, to: YM): YM[] {
    const vals = (this.valsByAsset.get(assetId) ?? []).filter((v) => ym(v.date) >= from && ym(v.date) <= to);
    const out: YM[] = [];
    for (let i = 1; i < vals.length; i++) {
      const a = vals[i - 1].value, b = vals[i].value, m = ym(vals[i].date);
      const d = b - a;
      if (Math.abs(d) <= 500 || (a > 0 && Math.abs(d) / a <= 0.2)) continue;
      const recorded = this.d.transactions.some((t) => t.assetId === assetId && ym(t.date) === m && (t.kind === 'inversion' || t.kind === 'desinversion'));
      if (!recorded) out.push(m);
    }
    return out;
  }

  /** Primer mes con valoración de un activo dentro del rango. */
  firstValuedMonth(assetId: string, from: YM): YM | null {
    const v = (this.valsByAsset.get(assetId) ?? []).find((x) => ym(x.date) >= from);
    return v ? ym(v.date) : null;
  }

  /**
   * Rentabilidad por Dietz modificado entre dos cierres de mes, para un conjunto de activos.
   * Separa las aportaciones de la rentabilidad. Devuelve null si faltan valoraciones.
   */
  dietz(assetIds: string[], from: YM, to: YM): { gain: number; ret: number; contributions: number; months: number } | null {
    let v0 = 0, v1 = 0, flows = 0, weighted = 0;
    const months = ymRange(from, to).length - 1;
    if (months <= 0) return null;
    let any = false;
    for (const id of assetIds) {
      const a = this.d.assets.find((x) => x.id === id);
      if (!a) continue;
      const s = this.assetValueAt(a, from), e = this.assetValueAt(a, to);
      if (!e) continue;
      any = true;
      v0 += s?.value ?? 0;
      v1 += e.value;
      for (const t of this.d.transactions) {
        if (t.assetId !== id) continue;
        const m = ym(t.date);
        if (m <= from || m > to) continue;
        const cf = t.kind === 'inversion' ? t.amount : t.kind === 'desinversion' ? -t.amount : 0;
        const elapsed = ymRange(from, m).length - 1;
        flows += cf;
        weighted += cf * ((months - elapsed + 0.5) / months);
      }
    }
    if (!any) return null;
    const gain = v1 - v0 - flows;
    const base = v0 + weighted;
    return { gain, ret: base > 0 ? gain / base : NaN, contributions: flows, months };
  }

  /** Último mes cerrado con datos de flujo (anterior al mes en curso). */
  defaultMonth(today = new Date()): YM | null {
    const cur = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const closed = this.months.filter((m) => m < cur);
    return closed.at(-1) ?? this.months.at(-1) ?? null;
  }
  lastWealthMonth(upTo?: YM): YM | null {
    const ms = upTo ? this.wealthMonths.filter((m) => m <= upTo) : this.wealthMonths;
    return ms.at(-1) ?? null;
  }
}

/* ------------- Indicadores de salud financiera ------------- */

export interface Indicator {
  key: string;
  name: string;
  value: number | null;
  format: 'pct' | 'months' | 'eur' | 'ratio';
  formula: string;
  meaning: string;
  threshold?: { value: number; better: 'higher' | 'lower' };
  note?: string;
}

export function indicators(model: Model, month: YM, s?: Settings): Indicator[] {
  const th = s?.thresholds;
  const last12 = model.lastN(month, 12);
  const f12 = model.sumFlows(last12);
  const n = last12.length || 1;
  const wm = model.lastWealthMonth(month);
  const w = wm ? model.wealth(wm) : null;
  const wPrev = wm ? model.wealth(ymAdd(wm, -12)) : null;
  const mortgage = model.liabilities().find((l) => l.type === 'hipoteca');
  const house = mortgage?.securedAssetId ? model.d.assets.find((a) => a.id === mortgage.securedAssetId) : undefined;
  // La vivienda se tasa con menos frecuencia que las inversiones: el LTV usa la última tasación hasta el mes
  // elegido; en el mes actual o el anterior admite también una tasación posterior de hasta hoy.
  const today = new Date().toISOString().slice(0, 10);
  const houseVals = house ? model.d.valuations.filter((v) => v.assetId === house.id && wm != null && v.date <= (wm >= ymAdd(ym(today), -1) && today > lastDay(wm) ? today : lastDay(wm))).sort((x, y) => x.date.localeCompare(y.date)) : [];
  const ltvMonth = houseVals.length ? (wm && ym(houseVals.at(-1)!.date) < wm ? wm : ym(houseVals.at(-1)!.date)) : null;
  const mortOut = mortgage && ltvMonth ? model.liabilityAt(mortgage, ltvMonth).outstanding : null;
  const houseVal = house && ltvMonth ? model.assetValueAt(house, ltvMonth)?.value ?? null : null;
  const essentialAvg = f12 ? f12.essential / n : null;
  const next12Debt = model.liabilities().reduce((acc, l) => {
    const sch = model.schedules.get(l.id);
    if (!sch || !wm) return acc;
    return acc + sch.filter((r) => r.month > wm && r.month <= ymAdd(wm, 12)).reduce((x, r) => x + r.payment, 0);
  }, 0);
  const unsplit = model.unsplitDebt.size > 0;
  const finIds = model.assets().filter((a) => ASSET_GROUP[a.assetClass] === 'financiero').map((a) => a.id);
  const ret = wm ? model.dietz(finIds, ymAdd(wm, -12), wm) : null;
  const inc = f12 ? inflow(f12) : null;
  const div = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null || b === 0 ? null : a / b);
  return [
    { key: 'savingsRate', name: 'Tasa de ahorro', value: div(f12 ? savings(f12) : null, inc), format: 'pct', formula: 'Ahorro neto / Ingresos netos (12 meses)', meaning: 'Parte de los ingresos que no se consume. El principal de las deudas no es gasto, los intereses sí.', threshold: th && { value: th.savingsRateMin / 100, better: 'higher' }, note: unsplit ? 'Hay cuotas de deuda sin desglosar: sus intereses no se restan.' : undefined },
    { key: 'debtToAssets', name: 'Endeudamiento patrimonial', value: w && !w.liabilitiesIncomplete.length ? div(w.liabilities, w.assets) : null, format: 'pct', formula: 'Pasivos / Activos', meaning: 'Proporción de los activos financiada con deuda.', threshold: th && { value: th.debtToAssetsMax / 100, better: 'lower' }, note: w?.liabilitiesIncomplete.length ? `Sin saldo de: ${w.liabilitiesIncomplete.join(', ')}` : undefined },
    { key: 'debtService', name: 'Servicio de la deuda', value: div(f12 ? debtService(f12) : null, inc), format: 'pct', formula: 'Cuotas de deuda / Ingresos netos (12 meses)', meaning: 'Esfuerzo mensual para atender préstamos.', threshold: th && { value: th.debtServiceMax / 100, better: 'lower' } },
    { key: 'passiveCoverage', name: 'Cobertura por rentas pasivas', value: div(f12?.passive, f12?.expense), format: 'pct', formula: 'Rentas pasivas / Gastos (12 meses)', meaning: 'Qué parte del gasto cubren dividendos, intereses y rentas.' },
    { key: 'autonomy', name: 'Meses de autonomía', value: div(w?.liquid, essentialAvg), format: 'months', formula: 'Liquidez disponible / Gasto esencial mensual medio', meaning: 'Meses que se podrían cubrir los gastos esenciales sin ingresos.', threshold: th && { value: th.autonomyMonthsMin, better: 'higher' } },
    { key: 'fixedWeight', name: 'Peso de los gastos fijos', value: div(f12?.fixed, inc), format: 'pct', formula: 'Gastos fijos / Ingresos (12 meses)', meaning: 'Rigidez del presupuesto.', threshold: th && { value: th.fixedCostsMax / 100, better: 'lower' } },
    { key: 'nwGrowth', name: 'Crecimiento patrimonial anual', value: w && wPrev?.hasData && !w.liabilitiesIncomplete.length ? div(w.net - wPrev.net, Math.abs(wPrev.net)) : null, format: 'pct', formula: '(Patrimonio neto hoy − hace 12 meses) / hace 12 meses', meaning: 'Incluye ahorro, revalorizaciones y amortización de deuda.' },
    { key: 'investCapacity', name: 'Capacidad de inversión mensual', value: f12 ? (savings(f12) - f12.principal - f12.debtUnsplit) / n : null, format: 'eur', formula: '(Ingresos − Gastos − Amortización de deuda) / meses', meaning: 'Excedente mensual medio disponible para invertir.' },
    { key: 'finReturn', name: 'Rentabilidad del patrimonio financiero', value: ret && Number.isFinite(ret.ret) ? ret.ret : null, format: 'pct', formula: 'Dietz modificado, 12 meses: (V₁ − V₀ − aportaciones) / (V₀ + aportaciones ponderadas)', meaning: 'Rentabilidad real de las inversiones, descontadas las aportaciones registradas.', note: 'Solo cuenta las aportaciones registradas como movimientos «inversión».' },
    { key: 'liquidityRatio', name: 'Ratio de liquidez', value: div(w?.liquid, next12Debt || null), format: 'ratio', formula: 'Liquidez / Cuotas de deuda de los próximos 12 meses', meaning: 'Veces que la liquidez cubre el servicio de la deuda a un año.' },
    { key: 'ltv', name: 'Préstamo / valor (LTV)', value: div(mortOut, houseVal), format: 'pct', formula: 'Capital pendiente hipoteca / Valor vivienda', meaning: 'Peso de la hipoteca sobre el valor del inmueble.', threshold: th && { value: th.ltvMax / 100, better: 'lower' } },
  ];
}

export const DEFAULT_THRESHOLDS = { savingsRateMin: 20, debtToAssetsMax: 40, debtServiceMax: 35, autonomyMonthsMin: 6, fixedCostsMax: 50, ltvMax: 80 };

export function budgetsFor(model: Model, year: number, month: number | null): Budget[] {
  return model.d.budgets.filter((b) => b.year === year && b.month === month && model.inScope(b.scope));
}

export function goalProgress(model: Model, g: Goal, month: YM) {
  let acc: number | null = g.manualAccumulated ?? null;
  if (g.linkedAssetIds.length) {
    acc = 0;
    for (const id of g.linkedAssetIds) {
      const a = model.d.assets.find((x) => x.id === id);
      const v = a ? model.assetValueAt(a, month) : null;
      if (v) acc += v.value;
    }
  }
  const pct = acc == null ? null : acc / g.target;
  const remaining = acc == null ? null : Math.max(g.target - acc, 0);
  const monthsNeeded = remaining != null && g.monthlyContribution ? Math.ceil(remaining / g.monthlyContribution) : null;
  const eta = monthsNeeded != null ? ymAdd(month, monthsNeeded) : null;
  let deviation: number | null = null;
  if (g.targetDate && acc != null) {
    const total = ymRange(ym(g.startDate), ym(g.targetDate)).length - 1;
    const elapsed = ymRange(ym(g.startDate), month).length - 1;
    if (total > 0) deviation = acc - g.target * Math.min(Math.max(elapsed / total, 0), 1);
  }
  return { acc, pct, remaining, monthsNeeded, eta, deviation };
}

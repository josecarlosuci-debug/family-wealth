import type { Model, MonthFlow } from '../engine/metrics';
import { savings, cashflow, debtService, inflow } from '../engine/metrics';
import { ymAdd, ymLabel, type YM } from '../lib/format';
import { Notice } from '../components/ui';

export const sv = (f: MonthFlow | null) => (f ? savings(f) : null);
export const rate = (f: MonthFlow | null) => (f && inflow(f) ? savings(f) / inflow(f) : null);
export const inc = (f: MonthFlow | null) => (f ? inflow(f) : null);
export const cf = (f: MonthFlow | null) => (f ? cashflow(f) : null);
export const ds = (f: MonthFlow | null) => (f ? debtService(f) : null);
export const val = <K extends keyof MonthFlow>(f: MonthFlow | null, k: K) => (f ? (f[k] as number) : null);

export function compare(model: Model, month: YM) {
  const y = Number(month.slice(0, 4));
  const mo = month.slice(5);
  const ytd = model.months.filter((m) => m.startsWith(String(y)) && m <= month);
  const ytdPrev = model.months.filter((m) => m.startsWith(String(y - 1)) && m.slice(5) <= mo);
  return {
    m: model.flow(month),
    pm: model.flow(ymAdd(month, -1)),
    py: model.flow(ymAdd(month, -12)),
    ytd: model.sumFlows(ytd),
    ytdPrev: model.sumFlows(ytdPrev),
    ytdMonths: ytd.length,
    year: y,
  };
}

/** Mes de patrimonio a usar: el último disponible si se mira el mes más reciente. */
export function wealthMonth(model: Model, month: YM | null): YM | null {
  if (!month) return model.lastWealthMonth();
  const def = model.defaultMonth();
  return def && month >= def ? model.lastWealthMonth() : model.lastWealthMonth(month);
}

export function DataNotes({ model }: { model: Model }) {
  const notes: string[] = [];
  for (const l of model.liabilities()) if (l.incomplete) notes.push(`${l.name}: ${l.assumptions ?? 'faltan condiciones del préstamo'}`);
  if (model.unsplitDebt.size) notes.push('Hay cuotas de deuda sin desglosar en principal e intereses: el gasto financiero no está incluido.');
  if (!notes.length) return null;
  return <Notice><b>Datos con supuestos.</b> {notes.map((n, i) => <span key={i} className="block">• {n}</span>)}</Notice>;
}

export const monthAxis = (ms: YM[]) => ms.map((m) => ymLabel(m, true));

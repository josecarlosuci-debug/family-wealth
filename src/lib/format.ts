const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const eur2 = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });
const num1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export const NA = 'Sin dato';
export const fmtEUR = (v: number | null | undefined, decimals = false) =>
  v == null || !Number.isFinite(v) ? NA : (decimals ? eur2 : eur).format(v);
export const fmtPct = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? NA : pct.format(v));
export const fmtNum = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? NA : num1.format(v));

export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** 'YYYY-MM' */
export type YM = string;
export const ym = (d: string) => d.slice(0, 7);
export const ymParts = (m: YM) => [Number(m.slice(0, 4)), Number(m.slice(5, 7))] as const;
export const ymLabel = (m: YM, short = false) => {
  const [y, mo] = ymParts(m);
  return short ? `${MONTHS_SHORT[mo - 1]} ${String(y).slice(2)}` : `${MONTHS[mo - 1]} ${y}`;
};
export const ymAdd = (m: YM, n: number): YM => {
  const [y, mo] = ymParts(m);
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};
export const ymRange = (from: YM, to: YM): YM[] => {
  const out: YM[] = [];
  for (let m = from; m <= to; m = ymAdd(m, 1)) out.push(m);
  return out;
};
export const lastDay = (m: YM) => {
  const [y, mo] = ymParts(m);
  return `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`;
};
export const todayISO = () => new Date().toISOString().slice(0, 10);

/** Parseo de importes en formato español o numérico. */
export function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/[€\s]/g, '');
  if (!s) return null;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

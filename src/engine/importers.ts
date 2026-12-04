// Importadores de los Excel de origen («Hoja de gastos familia FR» y «Patrimonio»)
// y de CSV/Excel genérico. Funcionan con libros SIN contraseña (SheetJS no descifra).
import * as XLSX from '@e965/xlsx';
import type { Asset, AssetClass, Liquidity, Scope, Transaction, Valuation } from '../types';
import { classify, normLabel, type Section } from './classify';
import { lastDay, parseAmount, type YM } from '../lib/format';

export interface RawTx {
  originKey: string;   // identidad estable: ámbito|mes|sección|concepto|nº de aparición
  scope: Scope;
  month: YM;
  section: Section;
  label: string;
  amount: number;
  cell: string;
  sheet: string;
}

export interface ParsedExpenses { kind: 'gastos'; year: number | null; rows: RawTx[]; warnings: string[]; excelTotals: Record<string, number> }
export interface RawValuation { assetKey: string; scope: Scope; section: string; label: string; month: YM; value: number; cell: string }
export interface ParsedWealth { kind: 'patrimonio'; year: number | null; rows: RawValuation[]; warnings: string[] }
export type Parsed = ParsedExpenses | ParsedWealth;

type Grid = unknown[][];
const col = (i: number) => XLSX.utils.encode_col(i);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const isDate = (v: unknown): v is Date => v instanceof Date && !Number.isNaN(v.getTime());
const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function readWorkbook(data: ArrayBuffer): XLSX.WorkBook {
  try {
    return XLSX.read(data, { type: 'array', cellDates: true, cellFormula: false });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/password|encrypt|CFB|ECMA-376/i.test(msg))
      throw new Error('El libro está protegido con contraseña. Guárdalo sin contraseña (Archivo › Información › Proteger libro) y vuelve a importarlo.');
    throw e;
  }
}

const grid = (ws: XLSX.WorkSheet): Grid => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }) as Grid;

export function detect(wb: XLSX.WorkBook): 'gastos' | 'patrimonio' | 'generico' {
  const names = wb.SheetNames.map((n) => n.toLowerCase());
  if (names.some((n) => n.startsWith('control'))) return 'gastos';
  if (names.some((n) => n.startsWith('patrimonio'))) return 'patrimonio';
  return 'generico';
}

/* ---------------- Hoja de gastos ---------------- */

export function parseExpenses(wb: XLSX.WorkBook): ParsedExpenses {
  const rows: RawTx[] = [];
  const warnings: string[] = [];
  const excelTotals: Record<string, number> = {};
  let year: number | null = null;
  for (const name of wb.SheetNames) {
    const lname = name.toLowerCase();
    if (!lname.startsWith('control')) continue;
    const scope: Scope = lname.includes('familia') ? 'comun' : 'jc';
    const g = grid(wb.Sheets[name]);
    const heads: number[] = [];
    g.forEach((r, i) => { if (isDate(r?.[0])) heads.push(i); });
    heads.push(g.length);
    for (let h = 0; h < heads.length - 1; h++) {
      const start = heads[h], end = heads[h + 1];
      const month = ymOf(g[start][0] as Date);
      year ??= Number(month.slice(0, 4));
      const seen = new Map<string, number>();
      let mode: 'items' | 'post' | 'sav' | 'end' = 'items';
      const push = (section: Section, label: string, v: unknown, c: number, r: number) => {
        const amount = parseAmount(v);
        if (amount == null) return; // celda vacía: sin dato (no se crea un 0)
        if (amount === 0) return;
        const base = `${scope}|${month}|${section}|${normLabel(label)}`;
        const k = (seen.get(base) ?? 0) + 1;
        seen.set(base, k);
        rows.push({ originKey: `${base}|${k}`, scope, month, section, label, amount, cell: `${col(c)}${r + 1}`, sheet: name });
      };
      for (let r = start + 2; r < end; r++) {
        const row = g[r] ?? [];
        const a = str(row[0]);
        if (mode === 'items' && a.toUpperCase() === 'TOTAL') {
          for (const [c, k] of [[1, 'ingresos'], [3, 'fijos'], [6, 'variables']] as const) {
            const v = parseAmount(row[c]);
            if (v != null) excelTotals[`${scope}|${month}|${k}`] = v;
          }
          mode = 'post';
          continue;
        }
        if (mode === 'items') {
          for (const [lc, vc, section] of [[0, 1, 'ingreso'], [2, 3, 'fijo'], [5, 6, 'variable']] as const) {
            const label = str(row[lc]);
            const v = row[vc];
            if (!label && (v == null || v === '')) continue;
            if (/^otros gastos:?$/i.test(label) && (v == null || v === '')) continue;
            if (!label && parseAmount(v) != null) warnings.push(`${name} ${col(vc)}${r + 1}: importe sin concepto (${v}); se importa como «Sin concepto».`);
            push(section, label || 'Sin concepto', v, vc, r);
          }
        } else {
          const f = str(row[5]);
          if (mode === 'post' && /^ahorro$/i.test(f)) { mode = 'sav'; continue; }
          if (mode === 'sav') {
            if (f.toUpperCase() === 'TOTAL') { mode = 'end'; continue; }
            if (f) push('ahorro', f, row[6], 6, r);
          }
        }
      }
    }
  }
  // Comprobación frente a los totales del propio Excel
  const sums: Record<string, number> = {};
  for (const t of rows) {
    const k = t.section === 'ingreso' ? 'ingresos' : t.section === 'fijo' ? 'fijos' : t.section === 'variable' ? 'variables' : null;
    if (k) sums[`${t.scope}|${t.month}|${k}`] = (sums[`${t.scope}|${t.month}|${k}`] ?? 0) + t.amount;
  }
  for (const [k, v] of Object.entries(excelTotals)) {
    const s = sums[k] ?? 0;
    if (Math.abs(s - v) > 0.01) warnings.push(`Total del Excel distinto de la suma de filas en ${k.replace(/\|/g, ' · ')}: Excel ${v.toFixed(2)} €, filas ${s.toFixed(2)} € (el rango SUM omite alguna fila).`);
  }
  return { kind: 'gastos', year, rows, warnings, excelTotals };
}

/* ---------------- Patrimonio ---------------- */

const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function parseWealth(wb: XLSX.WorkBook): ParsedWealth {
  const rows: RawValuation[] = [];
  const warnings: string[] = [];
  let year: number | null = null;
  for (const name of wb.SheetNames) {
    const lname = name.toLowerCase();
    if (!lname.startsWith('patrimonio')) {
      if (lname.includes('ingresos pasivos')) warnings.push(`Hoja «${name}» omitida: contiene valoraciones duplicadas de las hojas de patrimonio, no rentas.`);
      continue;
    }
    const scope: Scope = /jc/i.test(name) ? 'jc' : 'comun';
    const g = grid(wb.Sheets[name]);
    let hdr = -1;
    let y: number | null = null;
    g.forEach((r, i) => {
      if (hdr < 0 && (r ?? []).some((v) => normLabel(str(v)) === 'enero')) hdr = i;
      if (y == null) for (const v of r ?? []) if (typeof v === 'number' && v > 2000 && v < 2100) y = v;
    });
    if (hdr < 0 || y == null) { warnings.push(`Hoja «${name}»: no se encontró la fila de meses o el año.`); continue; }
    year ??= y;
    const monthCols: [number, number][] = [];
    (g[hdr] ?? []).forEach((v, c) => { const m = MONTH_NAMES.indexOf(normLabel(str(v))); if (m >= 0) monthCols.push([c, m + 1]); });
    let section = '';
    const seenKeys = new Set<string>();
    for (let r = hdr + 1; r < g.length; r++) {
      const row = g[r] ?? [];
      const a = str(row[0]);
      if (/patrimonio total|diferencia/i.test(a)) continue;
      if (a) section = a;
      const label = str(row[1]);
      if (!label || /^total$|diferencia/i.test(label)) continue;
      if (normLabel(label) === 'pasivos') { warnings.push(`${name} fila ${r + 1}: fila «Pasivos» sin valores mensuales; omitida.`); continue; }
      let key = `${scope}|${normLabel(section)}|${normLabel(label)}`;
      if (seenKeys.has(key)) key += `|${r}`;
      seenKeys.add(key);
      for (const [c, m] of monthCols) {
        const v = parseAmount(row[c]);
        if (v == null) continue;
        rows.push({ assetKey: key, scope, section, label, month: `${y}-${String(m).padStart(2, '0')}`, value: v, cell: `${col(c)}${r + 1}` });
      }
    }
    warnings.push(`Hoja «${name}»: se ignoran las columnas «Capital real / Intereses reales» (importes sin fila asignada).`);
  }
  return { kind: 'patrimonio', year, rows, warnings };
}

/** Clasificación de activos a partir de la sección y el nombre del Excel de patrimonio. */
export function assetFromKey(key: string, section: string, label: string): Omit<Asset, 'id'> {
  const s = normLabel(section);
  const l = normLabel(label);
  const scope = key.split('|')[0] as Scope;
  let assetClass: AssetClass = 'otro';
  let liquidity: Liquidity = 'media';
  let incomeGenerating = false;
  let name = label.trim();
  if (s.includes('cuentas corrientes')) { assetClass = 'cuenta_corriente'; liquidity = 'inmediata'; }
  else if (s.includes('otras cuentas')) { assetClass = 'cuenta_remunerada'; liquidity = 'inmediata'; incomeGenerating = true; name += ' (cuenta)'; }
  else if (s.includes('indexados')) { assetClass = 'fondos'; liquidity = 'alta'; name += s ? ' (fondo indexado)' : ''; }
  else if (s.includes('gestion')) { assetClass = 'fondos'; liquidity = 'alta'; name += ' (fondo gestión activa)'; }
  else if (s.includes('fondos inversion')) { assetClass = 'fondos'; liquidity = 'alta'; name = 'Fondo MyInvestor (Baelo Div. Creciente)'; incomeGenerating = true; }
  else if (s.startsWith('etf')) { assetClass = 'etf'; liquidity = 'alta'; incomeGenerating = true; }
  else if (s.includes('pension')) { assetClass = 'plan_pensiones'; liquidity = 'iliquido'; name = `Plan de pensiones ${label.trim()}`; }
  else if (s.includes('crowdlending')) { assetClass = 'inversion_alternativa'; liquidity = 'media'; incomeGenerating = true; name += ' (crowdlending)'; }
  else if (s.includes('crowdfunding')) { assetClass = 'inversion_alternativa'; liquidity = 'baja'; incomeGenerating = true; name += ' (crowdfunding inmob.)'; }
  else if (s.includes('acciones')) {
    if (l === 'etf') { assetClass = 'etf'; name = 'ETF (cartera personal)'; } else { assetClass = 'acciones'; name = `Acciones ${label.trim()}`; }
    liquidity = 'alta'; incomeGenerating = true;
  }
  name = name.replace(/\s+/g, ' ');
  return { name, assetClass, scope, ownerIds: [], institution: label.trim().split(' ')[0], liquidity, incomeGenerating, importKey: key };
}

/* ---------------- Conversión a registros ---------------- */

export interface CategoryLookup { (catKey: string): string | undefined }
export interface AssetLookup { (hint: string): string | undefined }
export interface LiabilityLookup { (key: string): string | undefined }

export function rawToTransaction(t: RawTx, ids: { cat: CategoryLookup; asset: AssetLookup; liab: LiabilityLookup; member: (k: 'jc' | 'pareja') => string | undefined }): Omit<Transaction, 'id'> {
  const c = classify(t.scope === 'comun' ? 'FR' : 'JC', t.section, t.label);
  return {
    date: `${t.month}-01`,
    amount: t.amount,
    kind: c.kind,
    concept: t.label,
    originalLabel: t.label,
    origin: `${t.sheet} ${t.cell}`,
    scope: t.scope,
    categoryId: c.catKey ? ids.cat(c.catKey) : undefined,
    memberId: c.member ? ids.member(c.member) : undefined,
    liabilityId: c.liabilityKey ? ids.liab(c.liabilityKey) : undefined,
    assetId: c.assetKey ? ids.asset(c.assetKey) : undefined,
    extraordinary: c.extraordinary,
    recurring: t.section === 'fijo' && !c.extraordinary,
    notes: c.transferNote,
    counterScope: c.fromCommon ? 'comun' : undefined,
    source: 'import',
    fingerprint: t.originKey,
  };
}

export function rawToValuation(v: RawValuation, assetId: string): Omit<Valuation, 'id'> {
  return { assetId, date: lastDay(v.month), value: v.value, source: 'import', note: `Excel ${v.cell}` };
}

/** Columnas de patrimonio idénticas al mismo mes del año anterior (copias sin actualizar). */
export function staleColumns(all: RawValuation[]): Set<string> {
  const by = new Map<string, Map<string, number>>(); // scope|month -> assetKey -> value
  for (const v of all) {
    const k = `${v.scope}|${v.month}`;
    if (!by.has(k)) by.set(k, new Map());
    by.get(k)!.set(v.assetKey, v.value);
  }
  const stale = new Set<string>();
  for (const [k, vals] of by) {
    const [scope, m] = k.split('|');
    const prev = by.get(`${scope}|${Number(m.slice(0, 4)) - 1}${m.slice(4)}`);
    if (!prev || vals.size < 3) continue;
    let same = 0;
    for (const [a, v] of vals) if (prev.get(a) === v) same++;
    if (same / vals.size >= 0.8) stale.add(k);
  }
  return stale;
}

/* ---------------- CSV / Excel genérico ---------------- */

export interface GenericMapping { date: string; amount: string; concept: string; category?: string; account?: string }

export function genericRows(wb: XLSX.WorkBook): Record<string, unknown>[] {
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { raw: true, defval: null }) as Record<string, unknown>[];
}

export function toDateISO(v: unknown): string | null {
  if (isDate(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const s = str(v);
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

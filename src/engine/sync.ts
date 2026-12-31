// Escritura de importaciones en la base local, con control de duplicados e historial.
import { db } from '../db';
import type { Asset, Category, ImportBatch, Liability, Member, Settings, Transaction, Valuation } from '../types';
import { CATEGORY_DEFS, getProfile, normLabel, setProfile } from './classify';
import {
  assetFromKey, parseExpenses, parseWealth, rawToTransaction, rawToValuation, readWorkbook, detect, staleColumns,
  type ParsedExpenses, type ParsedWealth, type RawTx,
} from './importers';
import { DEFAULT_THRESHOLDS } from './metrics';
import { uid } from '../lib/id';

export const catId = (key: string) => `cat_${key}`;

export async function ensureBase() {
  await db.transaction('rw', db.categories, db.members, db.settings, async () => {
    for (const c of CATEGORY_DEFS) {
      if (!(await db.categories.get(catId(c.key)))) {
        const rec: Category = { id: catId(c.key), name: c.name, kind: c.kind, incomeType: c.incomeType, passive: c.passive, fixed: c.fixed, essential: c.essential, color: c.color };
        await db.categories.put(rec);
      }
    }
    const members: Member[] = [
      { id: 'm_jc', name: 'Titular', role: 'adulto' },
      { id: 'm_pareja', name: 'Pareja', role: 'adulto' },
    ];
    for (const m of members) if (!(await db.members.get(m.id))) await db.members.put(m);
    if (!(await db.settings.get('settings'))) {
      const s: Settings = { id: 'settings', theme: 'system', thresholds: { ...DEFAULT_THRESHOLDS } };
      await db.settings.put(s);
    }
  });
}

export interface ImportReport {
  file: string;
  type: 'gastos' | 'patrimonio' | 'generico';
  created: number;
  updated: number;
  duplicates: number;
  skipped: number;
  warnings: string[];
}

async function resolveLiability(key: string): Promise<string> {
  const all = await db.liabilities.toArray();
  const found = key === 'hipoteca' ? all.find((l) => l.type === 'hipoteca') : all.find((l) => /familiar/i.test(l.name));
  if (found) return found.id;
  const l: Liability = key === 'hipoteca'
    ? { id: uid(), name: 'Hipoteca vivienda habitual', type: 'hipoteca', scope: 'comun', ownerIds: [], initialAmount: null, startDate: null, termMonths: null, annualRate: null, rateType: 'fijo', incomplete: true }
    : { id: uid(), name: 'Préstamo familiar', type: 'otra', scope: 'comun', ownerIds: [], initialAmount: null, startDate: null, termMonths: null, annualRate: 0, rateType: 'fijo', incomplete: true, assumptions: 'Se supone sin intereses: toda la cuota es amortización de principal.' };
  await db.liabilities.put(l);
  return l.id;
}

async function resolveAssetHint(hint: string): Promise<string | undefined> {
  const [scopeKey, ...rest] = hint.split('|');
  const scope = scopeKey === 'FR' ? 'comun' : 'jc';
  const needle = rest.join('|');
  const all = await db.assets.toArray();
  const words = needle.split(' ');
  const hit = all.find((a) => a.scope === scope && words.every((w) => (a.importKey ?? normLabel(a.name)).includes(w)));
  if (hit) return hit.id;
  const def = getProfile().assets?.[hint];
  if (def) {
    const a: Asset = { id: uid(), name: def.name, assetClass: def.assetClass, scope: def.scope, ownerIds: [], liquidity: def.liquidity ?? 'baja', incomeGenerating: false, importKey: `${def.scope}|${def.assetClass}|${needle}` };
    await db.assets.put(a);
    return a.id;
  }
  return undefined;
}

/** Clave de respaldo: celda + ámbito + mes + inicio del concepto (antes del primer paréntesis o cifra). */
const cellKey = (origin: string, scope: string, month: string, label: string) =>
  `${origin}|${scope}|${month}|${normLabel(label.split(/[(\d]/)[0]).replace(/[^a-z ]/g, '').trim()}`;

export async function importExpenses(p: ParsedExpenses, fileName: string): Promise<ImportReport> {
  await ensureBase();
  setProfile((await db.settings.get('settings'))?.classifierProfile);
  const rep: ImportReport = { file: fileName, type: 'gastos', created: 0, updated: 0, duplicates: 0, skipped: 0, warnings: [...p.warnings] };
  const copied = await copiedMonths(p);
  if (copied.size) {
    for (const k of copied) rep.warnings.push(`Mes ${k.replace('|', ' · ')} omitido: es copia del mismo mes del año anterior (sin actualizar).`);
    p = { ...p, rows: p.rows.filter((r) => !copied.has(`${r.scope}|${r.month}`)) };
  }
  const liabCache = new Map<string, string>();
  const assetCache = new Map<string, string | undefined>();
  for (const k of ['hipoteca', 'prestamo_familiar']) liabCache.set(k, await resolveLiability(k));
  const prof = getProfile();
  const hints = [...new Set([...prof.savings, ...prof.expense].map(([, c]) => c.assetKey).filter((h): h is string => !!h))];
  for (const h of hints) assetCache.set(h, await resolveAssetHint(h));
  const batch: ImportBatch = { id: uid(), ts: new Date().toISOString(), fileName, rows: p.rows.length, imported: 0, duplicates: 0 };
  const existing = new Map<string, Transaction>();
  for (const t of await db.transactions.where('fingerprint').anyOf(p.rows.map((r) => r.originKey)).toArray()) existing.set(t.fingerprint!, t);
  // Respaldo: si el texto del concepto cambió entre importaciones (p. ej. se añadió detalle entre paréntesis),
  // la huella cambia. Se reconoce el mismo movimiento por celda de origen + mes + ámbito + inicio del concepto.
  const origins = new Set(p.rows.map((r) => `${r.sheet} ${r.cell}`));
  const byCell = new Map<string, Transaction>();
  for (const t of await db.transactions.filter((t) => !!t.origin && origins.has(t.origin) && !!t.fingerprint).toArray()) byCell.set(cellKey(t.origin!, t.scope, t.date.slice(0, 7), t.originalLabel ?? t.concept), t);
  const used = new Set<string>();
  const puts: Transaction[] = [];
  for (const r of p.rows) {
    const rec = rawToTransaction(r, {
      cat: (k) => catId(k),
      asset: (h) => assetCache.get(h),
      liab: (k) => liabCache.get(k),
      member: (k) => (k === 'jc' ? 'm_jc' : 'm_pareja'),
    });
    if (rec.kind === 'inversion' && !rec.assetId) rep.warnings.push(`${r.sheet} ${r.cell}: aportación «${r.label}» sin activo asociado.`);
    let ex = existing.get(r.originKey);
    if (!ex) {
      const alt = byCell.get(cellKey(`${r.sheet} ${r.cell}`, r.scope, r.month, r.label));
      // Solo si ese movimiento no corresponde ya a otra fila de esta misma importación
      if (alt && !used.has(alt.id) && !p.rows.some((x) => x.originKey === alt.fingerprint)) ex = alt;
    }
    if (ex) {
      used.add(ex.id);
      if (ex.source === 'manual' || ex.edited) { rep.skipped++; continue; }
      const same = Math.abs(ex.amount - rec.amount) < 0.005 && ex.fingerprint === r.originKey;
      if (same) { rep.duplicates++; continue; }
      puts.push({ ...ex, amount: rec.amount, concept: rec.concept, originalLabel: rec.originalLabel, fingerprint: r.originKey, importBatchId: batch.id });
      rep.updated++;
      continue;
    }
    puts.push({ ...rec, id: uid(), importBatchId: batch.id });
    rep.created++;
  }
  batch.imported = rep.created + rep.updated;
  batch.duplicates = rep.duplicates;
  await db.transaction('rw', db.transactions, db.importBatches, db.audit, async () => {
    await db.transactions.bulkPut(puts);
    await db.importBatches.put(batch);
    await db.audit.add({ ts: batch.ts, table: 'transactions', action: 'import', summary: `${fileName}: ${rep.created} nuevos, ${rep.updated} actualizados, ${rep.duplicates} duplicados omitidos` });
  });
  return rep;
}

export async function importWealth(parsed: ParsedWealth[], fileName: string): Promise<ImportReport> {
  await ensureBase();
  const rep: ImportReport = { file: fileName, type: 'patrimonio', created: 0, updated: 0, duplicates: 0, skipped: 0, warnings: parsed.flatMap((p) => p.warnings) };
  const all = parsed.flatMap((p) => p.rows);
  // Incluye valoraciones ya guardadas para detectar copias respecto a años importados antes.
  const assets = await db.assets.toArray();
  const byKey = new Map(assets.filter((a) => a.importKey).map((a) => [a.importKey!, a]));
  const stored = await db.valuations.toArray();
  const keyOf = new Map(assets.map((a) => [a.id, a.importKey]));
  const ctx = [...all, ...stored.filter((v) => keyOf.get(v.assetId)).map((v) => {
    const k = keyOf.get(v.assetId)!;
    return { assetKey: k, scope: k.split('|')[0] as 'comun' | 'jc', section: '', label: '', month: v.date.slice(0, 7), value: v.value, cell: '' };
  })];
  const stale = staleColumns(ctx);
  for (const s of stale) if (all.some((r) => `${r.scope}|${r.month}` === s)) rep.warnings.push(`Columna ${s.replace('|', ' · ')} omitida: es idéntica al mismo mes del año anterior (no actualizada).`);
  const newAssets: Asset[] = [];
  for (const r of all) {
    if (!byKey.has(r.assetKey)) {
      const a: Asset = { id: uid(), ...assetFromKey(r.assetKey, r.section, r.label) };
      byKey.set(r.assetKey, a);
      newAssets.push(a);
    }
  }
  const existingVals = new Map(stored.map((v) => [`${v.assetId}|${v.date}`, v]));
  const puts: Valuation[] = [];
  for (const r of all) {
    if (stale.has(`${r.scope}|${r.month}`)) { rep.skipped++; continue; }
    const a = byKey.get(r.assetKey)!;
    const rec = rawToValuation(r, a.id);
    const ex = existingVals.get(`${a.id}|${rec.date}`);
    if (ex) {
      if (ex.source === 'manual') { rep.skipped++; continue; }
      if (Math.abs(ex.value - rec.value) < 0.005) { rep.duplicates++; continue; }
      puts.push({ ...ex, value: rec.value });
      rep.updated++;
    } else {
      puts.push({ ...rec, id: uid() });
      rep.created++;
    }
  }
  await db.transaction('rw', db.assets, db.valuations, db.audit, db.importBatches, async () => {
    await db.assets.bulkPut(newAssets);
    await db.valuations.bulkPut(puts);
    await db.importBatches.put({ id: uid(), ts: new Date().toISOString(), fileName, rows: all.length, imported: rep.created + rep.updated, duplicates: rep.duplicates });
    await db.audit.add({ ts: new Date().toISOString(), table: 'valuations', action: 'import', summary: `${fileName}: ${newAssets.length} activos nuevos, ${rep.created} valoraciones nuevas, ${rep.updated} actualizadas` });
  });
  return rep;
}

/**
 * Un Excel nuevo suele ser copia del año anterior con las fechas cambiadas mes a mes.
 * Solo se leen los meses del año más reciente que aparece en el libro; si el nombre del
 * fichero indica un año posterior a todas sus fechas, no se importa nada.
 */
export function keepLatestYear<T extends ParsedExpenses | ParsedWealth>(p: T, fileName: string): T {
  if (!p.rows.length) return p;
  const yearOf = (r: { month: string }) => Number(r.month.slice(0, 4));
  const last = Math.max(...p.rows.map(yearOf));
  const named = Math.max(0, ...[...fileName.matchAll(/(?<!\d)20\d{2}(?!\d)/g)].map((m) => Number(m[0])));
  if (named > last) return { ...p, rows: [], warnings: [`El fichero se llama ${named}, pero todas sus fechas son de ${last} o anteriores: no se ha importado nada. Cambia el año dentro del Excel.`] };
  const old = [...new Set(p.rows.filter((r) => yearOf(r) < last).map((r) => r.month))].sort();
  if (!old.length) return p;
  return {
    ...p, year: last, rows: p.rows.filter((r) => yearOf(r) === last),
    warnings: [...p.warnings.filter((w) => !old.some((m) => w.includes(m))), `Meses ignorados por no ser de ${last}: ${old.join(', ')}.`],
  } as T;
}

/** Meses de gastos que siguen siendo copia del mismo mes del año anterior (fecha cambiada, importes sin actualizar). */
async function copiedMonths(p: ParsedExpenses): Promise<Set<string>> {
  const out = new Set<string>();
  const groups = new Map<string, RawTx[]>();
  for (const r of p.rows) { const k = `${r.scope}|${r.month}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  for (const [k, rows] of groups) {
    const [scope, month] = k.split('|');
    const prefix = `${scope}|${Number(month.slice(0, 4)) - 1}${month.slice(4)}|`;
    const prev = new Map((await db.transactions.where('fingerprint').startsWith(prefix).toArray()).map((t) => [t.fingerprint!, t.amount]));
    const same = rows.filter((r) => { const v = prev.get(prefix + r.originKey.slice(k.length + 1)); return v != null && Math.abs(v - r.amount) < 0.005; }).length;
    if (rows.length >= 5 && same >= 0.9 * Math.max(rows.length, prev.size)) out.add(k);
  }
  return out;
}

/** Importa uno o varios ficheros detectando su tipo. */
export async function importFiles(files: { name: string; data: ArrayBuffer }[]): Promise<ImportReport[]> {
  const reports: ImportReport[] = [];
  const wealth: { name: string; p: ParsedWealth }[] = [];
  const expenses: { name: string; p: ParsedExpenses }[] = [];
  for (const f of files) {
    const wb = readWorkbook(f.data);
    const t = detect(wb);
    if (t === 'gastos') expenses.push({ name: f.name, p: keepLatestYear(parseExpenses(wb), f.name) });
    else if (t === 'patrimonio') wealth.push({ name: f.name, p: keepLatestYear(parseWealth(wb), f.name) });
    else reports.push({ file: f.name, type: 'generico', created: 0, updated: 0, duplicates: 0, skipped: 0, warnings: ['Formato no reconocido: usa la importación genérica de movimientos.'] });
  }
  wealth.sort((a, b) => (a.p.year ?? 0) - (b.p.year ?? 0));
  if (wealth.length) reports.push(await importWealth(wealth.map((w) => w.p), wealth.map((w) => w.name).join(', ')));
  expenses.sort((a, b) => (a.p.year ?? 0) - (b.p.year ?? 0));
  for (const e of expenses) reports.push(await importExpenses(e.p, e.name));
  return reports;
}

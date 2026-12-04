import { SCOPE_LABEL } from '../types';
import * as XLSX from '@e965/xlsx';
import { db, DATA_TABLES } from '../db';

export const BACKUP_FORMAT = 'family-wealth-backup';

export async function exportBackup(): Promise<string> {
  const data: Record<string, unknown[]> = {};
  for (const t of DATA_TABLES) data[t] = await db.table(t).toArray();
  return JSON.stringify({ format: BACKUP_FORMAT, version: 1, createdAt: new Date().toISOString(), data });
}

export async function restoreBackup(json: string) {
  const parsed = JSON.parse(json);
  if (parsed?.format !== BACKUP_FORMAT || !parsed.data) throw new Error('El fichero no es una copia de seguridad de Family Wealth.');
  await db.transaction('rw', DATA_TABLES.map((t) => db.table(t)), async () => {
    for (const t of DATA_TABLES) {
      await db.table(t).clear();
      const rows = parsed.data[t];
      if (Array.isArray(rows) && rows.length) await db.table(t).bulkPut(rows);
    }
    await db.audit.add({ ts: new Date().toISOString(), table: '*', action: 'restore', summary: `Restaurada copia del ${parsed.createdAt ?? 'fecha desconocida'}` });
  });
}

export async function wipeAll() {
  await db.transaction('rw', DATA_TABLES.map((t) => db.table(t)), async () => {
    for (const t of DATA_TABLES) await db.table(t).clear();
  });
}

export async function download(name: string, content: BlobPart, type: string) {
  const blob = new Blob([content], { type });
  // En el iPhone (app añadida a la pantalla de inicio) se usa el menú Compartir › Guardar en Archivos.
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  const file = new File([blob], name, { type });
  if (standalone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function exportExcel(kind: 'xlsx' | 'csv') {
  const [tx, cats, assets, vals, liabs] = await Promise.all([
    db.transactions.toArray(), db.categories.toArray(), db.assets.toArray(), db.valuations.toArray(), db.liabilities.toArray(),
  ]);
  const cn = new Map(cats.map((c) => [c.id, c.name]));
  const an = new Map(assets.map((a) => [a.id, a.name]));
  const ln = new Map(liabs.map((l) => [l.id, l.name]));
  const txRows = tx.sort((a, b) => a.date.localeCompare(b.date)).map((t) => ({
    Fecha: t.date, Ámbito: SCOPE_LABEL[t.scope], Naturaleza: t.kind, Concepto: t.concept,
    Categoría: cn.get(t.categoryId ?? '') ?? '', Importe: t.amount, Activo: an.get(t.assetId ?? '') ?? '', Pasivo: ln.get(t.liabilityId ?? '') ?? '',
    Extraordinario: t.extraordinary ? 'sí' : '', Origen: t.origin ?? t.source ?? '', Notas: t.notes ?? '',
  }));
  if (kind === 'csv') {
    const ws = XLSX.utils.json_to_sheet(txRows);
    download('family-wealth-movimientos.csv', '﻿' + XLSX.utils.sheet_to_csv(ws, { FS: ';' }), 'text/csv;charset=utf-8');
    return;
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'Movimientos');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(assets.map((a) => ({ Activo: a.name, Clase: a.assetClass, Ámbito: a.scope, Liquidez: a.liquidity, Entidad: a.institution ?? '', 'Fecha adquisición': a.acquisitionDate ?? '', 'Valor adquisición': a.acquisitionValue ?? '' }))), 'Activos');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(vals.sort((a, b) => a.date.localeCompare(b.date)).map((v) => ({ Fecha: v.date, Activo: an.get(v.assetId) ?? v.assetId, Valor: v.value, Estimación: v.estimate ? 'sí' : '', Nota: v.note ?? '' }))), 'Valoraciones');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(liabs.map((l) => ({ Pasivo: l.name, Tipo: l.type, Entidad: l.lender ?? '', 'Importe inicial': l.initialAmount ?? '', 'Tipo interés %': l.annualRate ?? '', 'Plazo (meses)': l.termMonths ?? '', Inicio: l.startDate ?? '', Cuota: l.monthlyPayment ?? '', Supuestos: l.assumptions ?? '' }))), 'Pasivos');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  download('family-wealth.xlsx', out, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

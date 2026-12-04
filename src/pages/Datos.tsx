import { SCOPE_LABEL } from '../types';
import { useState } from 'react';
import { Badge, Card, Field, Notice, PageHeader } from '../components/ui';
import { importFiles, ensureBase, type ImportReport } from '../engine/sync';
import { exportBackup, restoreBackup, wipeAll, download, exportExcel } from '../engine/backup';
import { genericRows, readWorkbook, toDateISO } from '../engine/importers';
import { db } from '../db';
import { decryptXlsx, isEncrypted, PasswordError } from '../engine/decrypt';
import { uid } from '../lib/id';
import { parseAmount } from '../lib/format';
import type { Scope, Transaction, TxKind } from '../types';

export default function Datos() {
  const [busy, setBusy] = useState(false);
  const [reports, setReports] = useState<ImportReport[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [pw, setPw] = useState(''); // solo en memoria; se borra tras importar
  const [stage, setStage] = useState('');
  const [confirmWipe, setConfirmWipe] = useState('');

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setErr(null);
    try {
      const json = [...files].find((f) => f.name.toLowerCase().endsWith('.json'));
      if (json) {
        if (!confirm('Restaurar la copia sustituirá TODOS los datos actuales. ¿Continuar?')) return;
        await restoreBackup(await json.text());
        await ensureBase();
        location.hash = '#/dashboard'; // la copia ya está cargada: se muestra el resumen
        setReports([{ file: json.name, type: 'generico', created: 0, updated: 0, duplicates: 0, skipped: 0, warnings: ['Copia de seguridad restaurada.'] }]);
      } else {
        const list: { name: string; data: ArrayBuffer }[] = [];
        for (const f of files) {
          let data = await f.arrayBuffer();
          if (isEncrypted(data)) {
            if (!pw) throw new Error(`«${f.name}» está protegido con contraseña. Escríbela en el campo «Contraseña de los Excel» y vuelve a seleccionarlo.`);
            setStage(`Descifrando «${f.name}»… (unos segundos)`);
            try { data = await decryptXlsx(data, pw); } catch (e) {
              if (e instanceof PasswordError) throw new Error(`Contraseña incorrecta para «${f.name}».`);
              throw e;
            }
          }
          list.push({ name: f.name, data });
        }
        setStage('Importando…');
        setReports(await importFiles(list));
        setPw('');
      }
    } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setBusy(false); setStage(''); }
  };

  const undoBatch = async (id: string, name: string) => {
    if (!confirm(`¿Eliminar los movimientos importados de «${name}»? Las modificaciones manuales se conservan.`)) return;
    const ids = (await db.transactions.where('importBatchId').equals(id).toArray()).filter((t) => !t.edited).map((t) => t.id);
    await db.transaction('rw', db.transactions, db.importBatches, db.audit, async () => {
      await db.transactions.bulkDelete(ids);
      await db.importBatches.delete(id);
      await db.audit.add({ ts: new Date().toISOString(), table: 'transactions', action: 'delete', summary: `Importación «${name}» deshecha (${ids.length} movimientos)` });
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Datos y copias de seguridad" subtitle="Todo se guarda localmente en este navegador (IndexedDB). Nada sale de tu equipo." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Importar" subtitle="Hojas de gastos y de patrimonio (formato de tus Excel), o una copia de seguridad .json">
          <label className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 p-8 text-center text-sm transition hover:border-indigo-400 dark:border-white/15 ${busy ? 'opacity-50' : ''}`}>
            <span className="text-2xl">⇪</span>
            <span className="mt-2 font-medium">Selecciona uno o varios ficheros</span>
            <span className="mt-1 text-xs text-slate-500">.xlsx (con o sin contraseña) · .json (copia de seguridad)</span>
            <input type="file" multiple accept=".xlsx,.xls,.json" className="hidden" disabled={busy} onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} />
          </label>
          <div className="mt-3"><Field label="Contraseña de los Excel (si la tienen)"><input className="input" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Escríbela antes de seleccionar los ficheros" /></Field></div>
          {stage && <p className="mt-2 text-xs text-indigo-600 dark:text-indigo-300">{stage}</p>}
          <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-slate-500">
            <li>Al reimportar una versión nueva del Excel solo se añaden los conceptos nuevos y se actualizan los importes que hayan cambiado. Lo que hayas editado a mano en la app no se sobrescribe.</li>
            <li>Las columnas de patrimonio que son copia exacta del mismo mes del año anterior se descartan (p. ej. diciembre sin actualizar).</li>
            <li>Los libros con contraseña se descifran en este dispositivo. La contraseña no se guarda ni se envía a ningún sitio y se borra al terminar la importación.</li>
          </ul>
          {err && <div className="mt-3"><Notice tone="rose">{err}</Notice></div>}
          {reports.map((r, i) => (
            <div key={i} className="mt-3 rounded-lg bg-slate-50 p-3 text-xs dark:bg-white/5">
              <p className="font-medium">{r.file}</p>
              <p className="mt-1"><Badge tone="emerald">{r.created} nuevos</Badge> <Badge tone="sky">{r.updated} actualizados</Badge> <Badge>{r.duplicates} duplicados omitidos</Badge> {r.skipped > 0 && <Badge tone="amber">{r.skipped} omitidos</Badge>}</p>
              {r.warnings.length > 0 && <details className="mt-1"><summary className="cursor-pointer text-slate-500">{[...new Set(r.warnings)].length} avisos</summary><ul className="mt-1 list-disc pl-4">{[...new Set(r.warnings)].map((w, j) => <li key={j}>{w}</li>)}</ul></details>}
            </div>
          ))}
        </Card>
        <Card title="Exportar y copias de seguridad">
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={async () => download(`family-wealth-copia-${new Date().toISOString().slice(0, 10)}.json`, await exportBackup(), 'application/json')}>Descargar copia completa (.json)</button>
            <button className="btn-ghost" onClick={() => exportExcel('xlsx')}>Exportar a Excel</button>
            <button className="btn-ghost" onClick={() => exportExcel('csv')}>Exportar movimientos CSV</button>
            <button className="btn-ghost" onClick={() => window.print()}>Informe PDF de la pantalla actual</button>
          </div>
          <p className="mt-3 text-xs text-slate-500">La copia .json contiene todos los datos y el historial. Guárdala en un lugar seguro: contiene información financiera sensible. Para restaurarla, selecciónala en el recuadro «Importar».</p>
          <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/10">
            <p className="text-sm font-semibold text-rose-600">Eliminar todos los datos</p>
            <p className="mb-2 text-xs text-slate-500">Borra definitivamente todo lo guardado en este navegador. Escribe BORRAR para confirmar.</p>
            <div className="flex gap-2"><input className="input !w-40" value={confirmWipe} onChange={(e) => setConfirmWipe(e.target.value)} /><button className="btn-danger" disabled={confirmWipe !== 'BORRAR'} onClick={async () => { await wipeAll(); await ensureBase(); setConfirmWipe(''); }}>Eliminar todo</button></div>
          </div>
        </Card>
      </div>
      <GenericImport />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Importaciones realizadas">
          <div className="max-h-80 overflow-auto"><Batches onUndo={undoBatch} /></div>
        </Card>
        <Card title="Historial de modificaciones"><AuditLog /></Card>
      </div>
    </div>
  );
}

function Batches({ onUndo }: { onUndo: (id: string, name: string) => void }) {
  const [rows, setRows] = useState<{ id: string; ts: string; fileName: string; imported: number; duplicates: number }[] | null>(null);
  if (rows === null) void db.importBatches.orderBy('ts').reverse().toArray().then(setRows);
  return <>{(rows ?? []).map((b) => (
    <div key={b.id} className="flex items-center justify-between border-t border-slate-100 py-1.5 text-xs first:border-0 dark:border-white/5">
      <span><span className="text-slate-500">{new Date(b.ts).toLocaleString('es-ES')}</span> · {b.fileName} · {b.imported} importados, {b.duplicates} duplicados</span>
      <button className="btn-ghost text-xs" onClick={() => { onUndo(b.id, b.fileName); setRows(null); }}>Deshacer</button>
    </div>))}</>;
}

function AuditLog() {
  const [rows, setRows] = useState<{ id?: number; ts: string; table: string; action: string; summary: string }[] | null>(null);
  if (rows === null) void db.audit.orderBy('ts').reverse().limit(200).toArray().then(setRows);
  return (
    <div className="max-h-80 overflow-auto">
      <button className="btn-ghost mb-2 text-xs" onClick={() => setRows(null)}>Actualizar</button>
      {(rows ?? []).map((a) => <div key={a.id} className="border-t border-slate-100 py-1 text-xs dark:border-white/5"><span className="text-slate-500">{new Date(a.ts).toLocaleString('es-ES')}</span> · <Badge>{a.action}</Badge> {a.table}: {a.summary}</div>)}
    </div>
  );
}

function GenericImport() {
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [name, setName] = useState('');
  const [map, setMap] = useState({ date: '', amount: '', concept: '', category: '' });
  const [scope, setScope] = useState<Scope>('comun');
  const [msg, setMsg] = useState('');
  const cols = rows?.length ? Object.keys(rows[0]) : [];
  const run = async () => {
    if (!rows) return;
    const existing = new Set((await db.transactions.toArray()).map((t) => t.fingerprint));
    const batchId = uid();
    const out: Transaction[] = [];
    let dup = 0, bad = 0;
    for (const r of rows) {
      const date = toDateISO(r[map.date]);
      const amt = parseAmount(r[map.amount]);
      const concept = String(r[map.concept] ?? '').trim();
      if (!date || amt == null || !concept) { bad++; continue; }
      const kind: TxKind = amt >= 0 ? 'ingreso' : 'gasto';
      const fp = `gen|${scope}|${date}|${amt.toFixed(2)}|${concept.toLowerCase()}`;
      if (existing.has(fp)) { dup++; continue; }
      existing.add(fp);
      out.push({ id: uid(), date, amount: Math.abs(amt), kind, concept, scope, source: 'import', importBatchId: batchId, fingerprint: fp, notes: map.category && r[map.category] ? `Categoría origen: ${r[map.category]}` : undefined });
    }
    await db.transaction('rw', db.transactions, db.importBatches, db.audit, async () => {
      await db.transactions.bulkPut(out);
      await db.importBatches.put({ id: batchId, ts: new Date().toISOString(), fileName: name, rows: rows.length, imported: out.length, duplicates: dup });
      await db.audit.add({ ts: new Date().toISOString(), table: 'transactions', action: 'import', summary: `${name}: ${out.length} movimientos (genérico)` });
    });
    setMsg(`${out.length} importados · ${dup} duplicados omitidos · ${bad} filas sin fecha/importe/concepto. Revisa su categoría y naturaleza en «Movimientos» (los importes negativos se registran como gasto y los positivos como ingreso).`);
  };
  return (
    <Card title="Importación genérica (CSV / Excel de banco)" subtitle="Para extractos bancarios u otros formatos: asigna las columnas">
      <input type="file" accept=".csv,.xlsx,.xls" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setName(f.name); setRows(genericRows(readWorkbook(await f.arrayBuffer()))); setMsg(''); }} className="text-sm" />
      {rows && <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-6">
        {(['date', 'amount', 'concept', 'category'] as const).map((k) => (
          <Field key={k} label={{ date: 'Fecha', amount: 'Importe (con signo)', concept: 'Concepto', category: 'Categoría (opcional)' }[k]}>
            <select className="input" value={map[k]} onChange={(e) => setMap({ ...map, [k]: e.target.value })}><option value="">—</option>{cols.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </Field>
        ))}
        <Field label="Ámbito"><select className="input" value={scope} onChange={(e) => setScope(e.target.value as Scope)}><option value="comun">Común</option><option value="jc">{SCOPE_LABEL.jc}</option></select></Field>
        <div className="flex items-end"><button className="btn-primary" disabled={!map.date || !map.amount || !map.concept} onClick={run}>Importar {rows.length} filas</button></div>
      </div>}
      {msg && <p className="mt-2 text-xs text-slate-600">{msg}</p>}
    </Card>
  );
}

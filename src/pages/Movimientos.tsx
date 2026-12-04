import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Field, Modal, PageHeader } from '../components/ui';
import type { Model } from '../engine/metrics';
import { fmtEUR, todayISO, ym, ymLabel } from '../lib/format';
import { db, remove, save } from '../db';
import { uid } from '../lib/id';
import { SCOPE_LABEL, type Recurring, type Scope, type Transaction, type TxKind } from '../types';

export const KIND_LABEL: Record<TxKind, string> = {
  ingreso: 'Ingreso', gasto: 'Gasto', transferencia: 'Transferencia interna', amortizacion: 'Amortización de principal', interes_deuda: 'Intereses de deuda',
  cuota_deuda: 'Cuota de deuda (se desglosa)', inversion: 'Aportación a inversión', desinversion: 'Retirada de inversión', compra_activo: 'Compra de activo',
};
const KIND_TONE: Partial<Record<TxKind, 'emerald' | 'rose' | 'slate' | 'amber' | 'sky' | 'indigo'>> = { ingreso: 'emerald', gasto: 'rose', transferencia: 'slate', cuota_deuda: 'amber', amortizacion: 'amber', interes_deuda: 'rose', inversion: 'sky', desinversion: 'sky', compra_activo: 'indigo' };

export default function Movimientos() {
  const { model } = useStore();
  if (!model) return null;
  return <Inner model={model} />;
}

function Inner({ model }: { model: Model }) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<TxKind | ''>('');
  const [cat, setCat] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<Transaction | null>(null);
  const [recEdit, setRecEdit] = useState<Recurring | null>(null);
  const all = model.d.transactions.filter((t) => model.inScope(t.scope));
  const rows = useMemo(() => all.filter((t) =>
    (!kind || t.kind === kind) && (!cat || t.categoryId === cat) && (!from || ym(t.date) >= from) && (!to || ym(t.date) <= to) &&
    (!q || `${t.concept} ${t.notes ?? ''} ${model.catName(t.categoryId)}`.toLowerCase().includes(q.toLowerCase())),
  ).sort((a, b) => b.date.localeCompare(a.date) || a.concept.localeCompare(b.concept)), [all, q, kind, cat, from, to]);
  const PER = 50;
  const total = rows.reduce((s, t) => s + (t.kind === 'ingreso' ? t.amount : t.kind === 'gasto' ? -t.amount : 0), 0);
  const blank = (): Transaction => ({ id: uid(), date: todayISO(), amount: 0, kind: 'gasto', concept: '', scope: model.scope === 'jc' ? 'jc' : 'comun', source: 'manual' });
  const months = [...model.months].reverse();

  const generateRecurring = async (m: string) => {
    const recs = model.d.recurring.filter((r) => r.active);
    const out: Transaction[] = [];
    for (const r of recs) {
      const mo = Number(m.slice(5, 7));
      const step = { mensual: 1, trimestral: 3, semestral: 6, anual: 12 }[r.frequency];
      if ((mo - r.startMonth + 12) % step !== 0) continue;
      const fp = `rec|${r.id}|${m}`;
      if (model.d.transactions.some((t) => t.fingerprint === fp)) continue;
      out.push({ id: uid(), date: `${m}-${String(Math.min(r.dayOfMonth, 28)).padStart(2, '0')}`, amount: r.amount, kind: r.kind, concept: r.concept, categoryId: r.categoryId, scope: r.scope ?? 'comun', recurring: true, source: 'recurrente', fingerprint: fp });
    }
    await db.transaction('rw', db.transactions, db.audit, async () => {
      await db.transactions.bulkPut(out);
      await db.audit.add({ ts: new Date().toISOString(), table: 'transactions', action: 'create', summary: `${out.length} movimientos recurrentes generados para ${m}` });
    });
    alert(`${out.length} movimientos recurrentes generados para ${ymLabel(m)}.`);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Movimientos" subtitle={`${rows.length.toLocaleString('es-ES')} movimientos · saldo ingresos − gastos del filtro: ${fmtEUR(total)}`}>
        <button className="btn-primary" onClick={() => setEdit(blank())}>+ Movimiento</button>
      </PageHeader>
      <Card>
        <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-6">
          <input className="input col-span-2" placeholder="Buscar concepto, nota o categoría…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          <select className="input" value={kind} onChange={(e) => { setKind(e.target.value as TxKind | ''); setPage(0); }}><option value="">Toda naturaleza</option>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="input" value={cat} onChange={(e) => { setCat(e.target.value); setPage(0); }}><option value="">Toda categoría</option>{model.d.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select className="input" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }}><option value="">Desde…</option>{months.map((m) => <option key={m} value={m}>{ymLabel(m)}</option>)}</select>
          <select className="input" value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }}><option value="">Hasta…</option>{months.map((m) => <option key={m} value={m}>{ymLabel(m)}</option>)}</select>
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[860px]">
          <thead><tr><th className="th">Fecha</th><th className="th">Concepto</th><th className="th">Naturaleza</th><th className="th">Categoría</th><th className="th">Ámbito</th><th className="th text-right">Importe</th><th className="th" /></tr></thead>
          <tbody>{rows.slice(page * PER, page * PER + PER).map((t) => (
            <tr key={t.id} className="border-t border-slate-100 hover:bg-slate-50 dark:border-white/5 dark:hover:bg-white/5">
              <td className="td whitespace-nowrap text-xs text-slate-500">{t.source === 'import' ? ymLabel(ym(t.date), true) : t.date}</td>
              <td className="td">{t.concept}{t.extraordinary && <Badge tone="amber">extra</Badge>}{t.notes && <span className="block text-[11px] text-slate-500">{t.notes}</span>}</td>
              <td className="td"><Badge tone={KIND_TONE[t.kind]}>{KIND_LABEL[t.kind]}</Badge></td>
              <td className="td text-xs">{t.categoryId ? model.catName(t.categoryId) : t.liabilityId ? model.d.liabilities.find((l) => l.id === t.liabilityId)?.name : t.assetId ? model.d.assets.find((a) => a.id === t.assetId)?.name : '—'}</td>
              <td className="td text-xs">{SCOPE_LABEL[t.scope]}</td>
              <td className={`td num text-right font-medium ${t.kind === 'ingreso' ? 'text-emerald-600' : t.kind === 'gasto' ? 'text-rose-600' : ''}`}>{fmtEUR(t.amount, true)}</td>
              <td className="td text-right"><button className="btn-ghost text-xs" onClick={() => setEdit(t)}>Editar</button></td>
            </tr>))}</tbody>
        </table></div>
        <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
          <span>Página {page + 1} de {Math.max(1, Math.ceil(rows.length / PER))}</span>
          <span className="flex gap-1"><button className="btn-ghost" disabled={!page} onClick={() => setPage(page - 1)}>‹ Anterior</button><button className="btn-ghost" disabled={(page + 1) * PER >= rows.length} onClick={() => setPage(page + 1)}>Siguiente ›</button></span>
        </div>
      </Card>

      <Card title="Movimientos recurrentes" subtitle="Plantillas para generar cada mes los cargos fijos" action={<span className="flex gap-2"><button className="btn-ghost" onClick={() => generateRecurring(todayISO().slice(0, 7))}>Generar mes actual</button><button className="btn-primary" onClick={() => setRecEdit({ id: uid(), concept: '', amount: 0, kind: 'gasto', dayOfMonth: 1, frequency: 'mensual', startMonth: 1, active: true })}>+ Plantilla</button></span>}>
        {model.d.recurring.length ? model.d.recurring.map((r) => (
          <div key={r.id} className="flex items-center justify-between border-t border-slate-100 py-1.5 text-sm first:border-0 dark:border-white/5">
            <span>{r.concept} <span className="text-xs text-slate-500">{r.frequency} · día {r.dayOfMonth} · {model.catName(r.categoryId)}</span>{!r.active && <Badge>inactiva</Badge>}</span>
            <span className="flex items-center gap-2"><b className="num">{fmtEUR(r.amount, true)}</b><button className="btn-ghost text-xs" onClick={() => setRecEdit(r)}>Editar</button></span>
          </div>)) : <p className="text-sm text-slate-500">Sin plantillas. Tus datos actuales son mensuales del Excel; las plantillas sirven si a partir de ahora registras en la app.</p>}
      </Card>

      <TxModal t={edit} model={model} onClose={() => setEdit(null)} />
      <Modal open={!!recEdit} title="Plantilla recurrente" onClose={() => setRecEdit(null)}>
        {recEdit && <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => { e.preventDefault(); await save('recurring', recEdit, `Plantilla ${recEdit.concept}`); setRecEdit(null); }}>
          <Field label="Concepto" className="col-span-2"><input className="input" value={recEdit.concept} onChange={(e) => setRecEdit({ ...recEdit, concept: e.target.value })} required /></Field>
          <Field label="Importe (€)"><input className="input" type="number" step="0.01" value={recEdit.amount || ''} onChange={(e) => setRecEdit({ ...recEdit, amount: Number(e.target.value) })} required /></Field>
          <Field label="Naturaleza"><select className="input" value={recEdit.kind} onChange={(e) => setRecEdit({ ...recEdit, kind: e.target.value as TxKind })}>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Categoría"><select className="input" value={recEdit.categoryId ?? ''} onChange={(e) => setRecEdit({ ...recEdit, categoryId: e.target.value || undefined })}><option value="">—</option>{model.d.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Frecuencia"><select className="input" value={recEdit.frequency} onChange={(e) => setRecEdit({ ...recEdit, frequency: e.target.value as Recurring['frequency'] })}><option value="mensual">Mensual</option><option value="trimestral">Trimestral</option><option value="semestral">Semestral</option><option value="anual">Anual</option></select></Field>
          <Field label="Día del mes"><input className="input" type="number" min={1} max={31} value={recEdit.dayOfMonth} onChange={(e) => setRecEdit({ ...recEdit, dayOfMonth: Number(e.target.value) })} /></Field>
          <Field label="Mes de inicio (1-12)"><input className="input" type="number" min={1} max={12} value={recEdit.startMonth} onChange={(e) => setRecEdit({ ...recEdit, startMonth: Number(e.target.value) })} /></Field>
          <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={recEdit.active} onChange={(e) => setRecEdit({ ...recEdit, active: e.target.checked })} /> Activa</label>
          <div className="col-span-2 flex justify-between"><button type="button" className="btn-danger" onClick={async () => { await remove('recurring', recEdit.id); setRecEdit(null); }}>Eliminar</button><button className="btn-primary">Guardar</button></div>
        </form>}
      </Modal>
    </div>
  );
}

export function TxModal({ t, model, onClose }: { t: Transaction | null; model: Model; onClose: () => void }) {
  const [s, setS] = useState<Transaction | null>(t);
  if (t && s?.id !== t.id) setS(t);
  if (!t || !s) return null;
  const set = (p: Partial<Transaction>) => setS({ ...s, ...p });
  const catsForKind = model.d.categories.filter((c) => (s.kind === 'ingreso' ? c.kind === 'ingreso' : c.kind === 'gasto'));
  return (
    <Modal open wide title={model.d.transactions.some((x) => x.id === s.id) ? 'Editar movimiento' : 'Nuevo movimiento'} onClose={onClose}>
      <form className="grid grid-cols-2 gap-3 sm:grid-cols-3" onSubmit={async (e) => { e.preventDefault(); await save('transactions', { ...s, ...(s.source === 'import' ? { edited: true } : {}) }, `Movimiento ${s.concept} ${s.date}`); onClose(); }}>
        <Field label="Fecha"><input className="input" type="date" value={s.date} onChange={(e) => set({ date: e.target.value })} required /></Field>
        <Field label="Importe (€, positivo)"><input className="input num" type="number" step="0.01" min={0} value={s.amount || ''} onChange={(e) => set({ amount: Number(e.target.value) })} required /></Field>
        <Field label="Ámbito"><select className="input" value={s.scope} onChange={(e) => set({ scope: e.target.value as Scope })}><option value="comun">Común</option><option value="jc">{SCOPE_LABEL.jc}</option></select></Field>
        <Field label="Concepto" className="col-span-2 sm:col-span-3"><input className="input" value={s.concept} onChange={(e) => set({ concept: e.target.value })} required /></Field>
        <Field label="Naturaleza económica" className="col-span-2"><select className="input" value={s.kind} onChange={(e) => set({ kind: e.target.value as TxKind })}>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {(s.kind === 'ingreso' || s.kind === 'gasto') && <Field label="Categoría"><select className="input" value={s.categoryId ?? ''} onChange={(e) => set({ categoryId: e.target.value || undefined })}><option value="">—</option>{catsForKind.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        {['amortizacion', 'interes_deuda', 'cuota_deuda'].includes(s.kind) && <Field label="Pasivo"><select className="input" value={s.liabilityId ?? ''} onChange={(e) => set({ liabilityId: e.target.value || undefined })}><option value="">—</option>{model.d.liabilities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
        {['inversion', 'desinversion', 'compra_activo'].includes(s.kind) && <Field label="Activo"><select className="input" value={s.assetId ?? ''} onChange={(e) => set({ assetId: e.target.value || undefined })}><option value="">—</option>{model.d.assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
        {s.kind === 'ingreso' && <Field label="Perceptor"><select className="input" value={s.memberId ?? ''} onChange={(e) => set({ memberId: e.target.value || undefined })}><option value="">—</option>{model.d.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>}
        {s.kind === 'transferencia' && <Field label="Origen del dinero"><select className="input" value={s.counterScope ?? ''} onChange={(e) => set({ counterScope: (e.target.value || undefined) as Scope | undefined })}><option value="">Mismo ámbito</option><option value="comun">Desde común</option><option value="jc">Desde {SCOPE_LABEL.jc}</option></select></Field>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.extraordinary} onChange={(e) => set({ extraordinary: e.target.checked })} /> Extraordinario</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.recurring} onChange={(e) => set({ recurring: e.target.checked })} /> Recurrente</label>
        <Field label="Notas" className="col-span-2 sm:col-span-3"><textarea className="input" rows={2} value={s.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
        {s.origin && <p className="col-span-2 text-xs text-slate-500 sm:col-span-3">Origen: {s.origin}{s.originalLabel && s.originalLabel !== s.concept ? ` · texto original: «${s.originalLabel}»` : ''}</p>}
        <div className="col-span-2 flex justify-between pt-2 sm:col-span-3">
          <button type="button" className="btn-danger" onClick={async () => { if (confirm('¿Eliminar este movimiento?')) { await remove('transactions', s.id, `Movimiento ${s.concept} ${s.date} eliminado`); onClose(); } }}>Eliminar</button>
          <button className="btn-primary">Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

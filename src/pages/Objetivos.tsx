import { SCOPE_LABEL } from '../types';
import { useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Empty, Field, Modal, PageHeader, Progress } from '../components/ui';
import { goalProgress, ASSET_GROUP, type Model } from '../engine/metrics';
import { fmtEUR, fmtPct, todayISO, ymLabel, type YM } from '../lib/format';
import { remove, save } from '../db';
import { uid } from '../lib/id';
import type { Goal, GoalType, Scope } from '../types';

const GOAL_LABEL: Record<GoalType, string> = {
  emergencia: 'Fondo de emergencia', jubilacion: 'Jubilación', independencia: 'Independencia financiera', educacion: 'Educación de los hijos',
  vehiculo: 'Compra de vehículo', viajes: 'Viajes', amortizacion: 'Amortización hipotecaria', inversion: 'Inversión a largo plazo', patrimonio: 'Objetivo patrimonial', otro: 'Otro',
};

export default function Objetivos() {
  const { model, month } = useStore();
  if (!model) return null;
  return <Inner model={model} month={model.lastWealthMonth() ?? month ?? todayISO().slice(0, 7)} />;
}

function Inner({ model, month }: { model: Model; month: YM }) {
  const [edit, setEdit] = useState<Goal | null>(null);
  const goals = model.d.goals.filter((g) => model.inScope(g.scope));
  const blank = (): Goal => ({ id: uid(), name: '', type: 'emergencia', scope: model.scope === 'jc' ? 'jc' : 'comun', target: 0, linkedAssetIds: [], startDate: todayISO(), monthlyContribution: null });
  return (
    <div className="space-y-5">
      <PageHeader title="Ahorro y objetivos financieros" subtitle={`Acumulado calculado con las valoraciones a ${ymLabel(month)}`}>
        <button className="btn-primary" onClick={() => setEdit(blank())}>+ Objetivo</button>
      </PageHeader>
      {!goals.length && <Empty>No hay objetivos. Crea, por ejemplo, un fondo de emergencia vinculado a tus cuentas remuneradas: el acumulado se actualizará solo con cada valoración.</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {goals.map((g) => {
          const p = goalProgress(model, g, month);
          return (
            <Card key={g.id} title={g.name} subtitle={GOAL_LABEL[g.type]} action={<button className="btn-ghost" onClick={() => setEdit(g)}>Editar</button>}>
              <div className="mb-2 flex items-baseline justify-between"><span className="num text-2xl font-semibold">{fmtEUR(p.acc)}</span><span className="num text-sm text-slate-500">de {fmtEUR(g.target)}</span></div>
              <Progress value={p.pct} tone={p.pct != null && p.pct >= 1 ? 'bg-emerald-500' : 'bg-indigo-500'} />
              <dl className="mt-3 grid grid-cols-2 gap-y-1 text-xs">
                <dt className="text-slate-500">Cumplimiento</dt><dd className="num text-right font-medium">{fmtPct(p.pct)}</dd>
                <dt className="text-slate-500">Aportación mensual</dt><dd className="num text-right">{fmtEUR(g.monthlyContribution)}</dd>
                <dt className="text-slate-500">Fecha estimada</dt><dd className="text-right">{p.eta ? ymLabel(p.eta) : p.pct != null && p.pct >= 1 ? 'Conseguido' : 'Sin dato'}</dd>
                <dt className="text-slate-500">Fecha objetivo</dt><dd className="text-right">{g.targetDate ?? '—'}</dd>
                <dt className="text-slate-500">Desviación vs plan lineal</dt><dd className={`num text-right ${p.deviation == null ? '' : p.deviation >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{fmtEUR(p.deviation)}</dd>
              </dl>
              {g.linkedAssetIds.length > 0 && <p className="mt-2 text-[11px] text-slate-500">Vinculado a: {g.linkedAssetIds.map((id) => model.d.assets.find((a) => a.id === id)?.name).filter(Boolean).join(', ')}</p>}
              {p.eta && g.targetDate && p.eta > g.targetDate.slice(0, 7) && <Badge tone="rose">No se alcanza a tiempo con la aportación actual</Badge>}
            </Card>
          );
        })}
      </div>
      <Modal open={!!edit} title={edit?.name ? `Objetivo: ${edit.name}` : 'Nuevo objetivo'} onClose={() => setEdit(null)} wide>
        {edit && <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => { e.preventDefault(); await save('goals', edit, `Objetivo ${edit.name}`); setEdit(null); }}>
          <Field label="Nombre" className="col-span-2"><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
          <Field label="Tipo"><select className="input" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as GoalType })}>{Object.entries(GOAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Ámbito"><select className="input" value={edit.scope} onChange={(e) => setEdit({ ...edit, scope: e.target.value as Scope })}><option value="comun">Común</option><option value="jc">{SCOPE_LABEL.jc}</option></select></Field>
          <Field label="Importe objetivo (€)"><input className="input" type="number" value={edit.target || ''} onChange={(e) => setEdit({ ...edit, target: Number(e.target.value) })} required /></Field>
          <Field label="Aportación mensual prevista (€)"><input className="input" type="number" value={edit.monthlyContribution ?? ''} onChange={(e) => setEdit({ ...edit, monthlyContribution: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
          <Field label="Fecha de inicio"><input className="input" type="date" value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} /></Field>
          <Field label="Fecha objetivo"><input className="input" type="date" value={edit.targetDate ?? ''} onChange={(e) => setEdit({ ...edit, targetDate: e.target.value || undefined })} /></Field>
          <Field label="Acumulado manual (si no se vincula a activos)" className="col-span-2"><input className="input" type="number" value={edit.manualAccumulated ?? ''} onChange={(e) => setEdit({ ...edit, manualAccumulated: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
          <div className="col-span-2"><span className="label">Activos vinculados (el acumulado será su valor)</span>
            <div className="grid max-h-48 grid-cols-1 gap-1 overflow-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2 dark:border-white/10">
              {model.d.assets.filter((a) => !a.archived && ASSET_GROUP[a.assetClass] === 'financiero').map((a) => (
                <label key={a.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={edit.linkedAssetIds.includes(a.id)} onChange={(e) => setEdit({ ...edit, linkedAssetIds: e.target.checked ? [...edit.linkedAssetIds, a.id] : edit.linkedAssetIds.filter((x) => x !== a.id) })} />{a.name} <span className="text-slate-400">{a.scope === 'jc' ? SCOPE_LABEL.jc : 'común'}</span></label>
              ))}
            </div>
          </div>
          <div className="col-span-2 flex justify-between pt-2">
            <button type="button" className="btn-danger" onClick={async () => { await remove('goals', edit.id, `Objetivo ${edit.name} eliminado`); setEdit(null); }}>Eliminar</button>
            <button className="btn-primary">Guardar</button>
          </div>
        </form>}
      </Modal>
    </div>
  );
}

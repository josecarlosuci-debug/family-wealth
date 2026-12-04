import { NAMES, SCOPE_LABEL } from '../types';
import { useState } from 'react';
import { useStore } from '../store';
import { Card, Field, Modal, PageHeader, Seg } from '../components/ui';
import { db, save } from '../db';
import { uid } from '../lib/id';
import type { Category, IncomeType, Member } from '../types';

export default function Ajustes() {
  const { data } = useStore();
  const [c, setC] = useState<Category | null>(null);
  const [m, setM] = useState<Member | null>(null);
  if (!data) return null;
  const theme = data.settings?.theme ?? 'system';
  const counts = new Map<string, number>();
  for (const t of data.transactions) if (t.categoryId) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
  return (
    <div className="space-y-5">
      <PageHeader title="Ajustes" />
      <Card title="Apariencia"><Seg value={theme} onChange={(v) => db.settings.update('settings', { theme: v })} options={[['system', 'Sistema'], ['light', 'Claro'], ['dark', 'Oscuro']]} /></Card>
      <Card title="Titularidad" subtitle={`Bienes y deudas en copropiedad con ${NAMES.pareja} (p. ej. vivienda e hipoteca)`}>
        <Seg value={data.settings?.applyOwnership === false ? 'full' : 'share'} onChange={(v) => db.settings.update('settings', { applyOwnership: v === 'share' })} options={[['share', 'Según mi titularidad (p. ej. 50 %)'], ['full', 'Al 100 % (patrimonio familiar)']]} />
      </Card>
      <Card title="Miembros de la unidad familiar" action={<button className="btn-ghost" onClick={() => setM({ id: uid(), name: '', role: 'hijo' })}>+ Miembro</button>}>
        {data.members.map((x) => <div key={x.id} className="flex justify-between border-t border-slate-100 py-1.5 text-sm first:border-0 dark:border-white/5"><span>{x.name} <span className="text-xs text-slate-500">{x.role}</span></span><button className="btn-ghost text-xs" onClick={() => setM(x)}>Editar</button></div>)}
        <p className="mt-2 text-xs text-slate-500">Ámbitos: «Común» (hoja familiar) y «{SCOPE_LABEL.jc}» (hoja personal). Las inversiones propias de {NAMES.pareja} no se incluyen.</p>
      </Card>
      <Card title="Categorías" subtitle="Las de origen se conservan; el texto original del Excel queda en cada movimiento" action={<button className="btn-primary" onClick={() => setC({ id: uid(), name: '', kind: 'gasto', color: '#64748b' })}>+ Categoría</button>}>
        <div className="grid gap-x-6 md:grid-cols-2">
          {(['ingreso', 'gasto'] as const).map((k) => (
            <div key={k}><p className="mb-1 text-xs font-semibold uppercase text-slate-400">{k === 'ingreso' ? 'Ingresos' : 'Gastos'}</p>
              {data.categories.filter((x) => x.kind === k).map((x) => (
                <div key={x.id} className="flex items-center justify-between border-t border-slate-100 py-1.5 text-sm dark:border-white/5">
                  <span><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: x.color }} />{x.name} <span className="text-[11px] text-slate-500">{[x.fixed ? 'fijo' : k === 'gasto' ? 'variable' : '', x.essential ? 'esencial' : k === 'gasto' ? 'discrecional' : '', x.passive ? 'pasivo' : ''].filter(Boolean).join(' · ')} · {counts.get(x.id) ?? 0} mov.</span></span>
                  <button className="btn-ghost text-xs" onClick={() => setC(x)}>Editar</button>
                </div>))}
            </div>))}
        </div>
      </Card>
      <Card title="Privacidad y seguridad">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>La aplicación es un único fichero HTML que funciona sin conexión; una política de seguridad bloquea cualquier conexión de red.</li>
          <li>Los datos se guardan en el almacenamiento local de este navegador y perfil. Otro navegador u otro equipo no los verá: usa las copias de seguridad para trasladarlos.</li>
          <li>No se almacenan credenciales bancarias. Protege tu equipo con contraseña; si lo compartes, usa un perfil de navegador propio.</li>
        </ul>
      </Card>
      <Modal open={!!c} title="Categoría" onClose={() => setC(null)}>
        {c && <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => { e.preventDefault(); await save('categories', c, `Categoría ${c.name}`); setC(null); }}>
          <Field label="Nombre" className="col-span-2"><input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} required /></Field>
          <Field label="Tipo"><select className="input" value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value as Category['kind'] })}><option value="gasto">Gasto</option><option value="ingreso">Ingreso</option></select></Field>
          <Field label="Color"><input className="input h-9" type="color" value={c.color ?? '#64748b'} onChange={(e) => setC({ ...c, color: e.target.value })} /></Field>
          {c.kind === 'gasto' ? <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!c.fixed} onChange={(e) => setC({ ...c, fixed: e.target.checked })} /> Gasto fijo</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!c.essential} onChange={(e) => setC({ ...c, essential: e.target.checked })} /> Esencial</label>
          </> : <>
            <Field label="Tipo de ingreso"><select className="input" value={c.incomeType ?? 'otros'} onChange={(e) => setC({ ...c, incomeType: e.target.value as IncomeType })}>{['salario', 'actividad_profesional', 'extraordinario', 'dividendos', 'intereses', 'rentas_inmobiliarias', 'otros'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!c.passive} onChange={(e) => setC({ ...c, passive: e.target.checked })} /> Ingreso pasivo</label>
          </>}
          <div className="col-span-2 flex justify-end"><button className="btn-primary">Guardar</button></div>
        </form>}
      </Modal>
      <Modal open={!!m} title="Miembro" onClose={() => setM(null)}>
        {m && <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => { e.preventDefault(); await save('members', m, `Miembro ${m.name}`); setM(null); }}>
          <Field label="Nombre"><input className="input" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} required /></Field>
          <Field label="Rol"><select className="input" value={m.role} onChange={(e) => setM({ ...m, role: e.target.value as Member['role'] })}><option value="adulto">Adulto</option><option value="hijo">Hijo/a</option><option value="otro">Otro</option></select></Field>
          <div className="col-span-2 flex justify-end"><button className="btn-primary">Guardar</button></div>
        </form>}
      </Modal>
    </div>
  );
}

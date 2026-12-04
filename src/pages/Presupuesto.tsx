import { SCOPE_LABEL } from '../types';
import { useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Empty, Field, Kpi, Modal, Notice, PageHeader, Progress, Seg } from '../components/ui';
import type { Model } from '../engine/metrics';
import { fmtEUR, fmtPct, MONTHS, todayISO, ymAdd, ymLabel, ymRange, type YM } from '../lib/format';
import { db, remove, save } from '../db';
import { uid } from '../lib/id';
import type { Budget, PlannedExpense, Scope } from '../types';

export default function Presupuesto() {
  const { model, month } = useStore();
  if (!model || !month) return null;
  return <Inner model={model} month={month} />;
}

function Inner({ model, month }: { model: Model; month: YM }) {
  const [mode, setMode] = useState<'mes' | 'anual'>('mes');
  const year = Number(month.slice(0, 4));
  const mo = Number(month.slice(5, 7));
  const editable = model.scope !== 'todo';
  const scope = model.scope as Scope;
  const expenseCats = model.d.categories.filter((c) => c.kind === 'gasto');
  const budgets = model.d.budgets.filter((b) => model.inScope(b.scope) && b.year === year);
  const monthlyBudget = (cid: string, m: number) => budgets.filter((b) => b.categoryId === cid && b.month === m).reduce((s, b) => s + b.amount, 0)
    || budgets.filter((b) => b.categoryId === cid && b.month === null).reduce((s, b) => s + b.amount / 12, 0);
  const annualBudget = (cid: string) => Array.from({ length: 12 }, (_, i) => monthlyBudget(cid, i + 1)).reduce((a, b) => a + b, 0);
  const f = model.flow(month);
  const ytdMonths = model.months.filter((m) => m.startsWith(String(year)) && m <= month);
  const ytd = model.sumFlows(ytdMonths);
  const now = new Date();
  const isCurrentMonth = month === todayISO().slice(0, 7);
  const dayFrac = isCurrentMonth ? now.getDate() / new Date(year, mo, 0).getDate() : 1;

  const rows = expenseCats.map((c) => {
    const budget = mode === 'mes' ? monthlyBudget(c.id, mo) : annualBudget(c.id);
    const real = mode === 'mes' ? f?.byCat[c.id] ?? 0 : ytd?.byCat[c.id] ?? 0;
    const remainingMonths = 12 - ytdMonths.length;
    const forecast = mode === 'mes' ? real / dayFrac : real + Array.from({ length: remainingMonths }, (_, i) => monthlyBudget(c.id, 12 - i)).reduce((a, b) => a + b, 0);
    return { c, budget, real, pct: budget ? real / budget : null, dev: budget ? real - budget : null, forecast };
  }).filter((r) => r.budget || r.real);
  const tb = rows.reduce((s, r) => s + r.budget, 0), tr = rows.reduce((s, r) => s + r.real, 0), tf = rows.reduce((s, r) => s + r.forecast, 0);

  const setBudget = async (cid: string, amount: number) => {
    const m = mode === 'mes' ? mo : null;
    const ex = model.d.budgets.find((b) => b.scope === scope && b.year === year && b.month === m && b.categoryId === cid);
    if (!amount) { if (ex) await remove('budgets', ex.id, 'Presupuesto eliminado'); return; }
    const rec: Budget = { id: ex?.id ?? uid(), year, month: m, categoryId: cid, amount, scope };
    await save('budgets', rec, `Presupuesto ${model.catName(cid)} ${m ? MONTHS[m - 1] : 'anual'} ${year}: ${amount} €`);
  };

  const fromAverage = async () => {
    const prev = ymRange(ymAdd(month, -12), ymAdd(month, -1)).filter((m) => model.flows.has(m));
    const recs: Budget[] = [];
    for (const c of expenseCats) {
      const avg = prev.reduce((s, m) => s + (model.flow(m)?.byCat[c.id] ?? 0), 0) / (prev.length || 1);
      if (avg < 1) continue;
      for (let m = 1; m <= 12; m++) {
        const ex = model.d.budgets.find((b) => b.scope === scope && b.year === year && b.month === m && b.categoryId === c.id);
        recs.push({ id: ex?.id ?? uid(), year, month: m, categoryId: c.id, amount: Math.round(avg), scope });
      }
    }
    await db.transaction('rw', db.budgets, db.audit, async () => {
      await db.budgets.bulkPut(recs);
      await db.audit.add({ ts: new Date().toISOString(), table: 'budgets', action: 'create', summary: `Presupuesto ${year} generado desde la media de 12 meses (${recs.length} partidas)` });
    });
  };

  const [pe, setPe] = useState<PlannedExpense | null>(null);
  const planned = model.d.plannedExpenses.filter((p) => p.date >= `${year}-01-01`).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="space-y-5">
      <PageHeader title="Presupuesto familiar" subtitle={mode === 'mes' ? ymLabel(month) : `Ejercicio ${year} (real acumulado a ${ymLabel(month)})`}>
        <Seg value={mode} onChange={setMode} options={[['mes', 'Mensual'], ['anual', 'Anual']]} />
        {editable && <button className="btn-ghost" onClick={fromAverage} title="Crea partidas mensuales con la media de los 12 meses anteriores">Generar desde media 12 m</button>}
      </PageHeader>
      {!editable && <Notice tone="sky">Vista «Total»: suma los presupuestos de Común y {SCOPE_LABEL.jc}. Para crear o editar partidas, elige «Común» o «{SCOPE_LABEL.jc}» arriba.</Notice>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Presupuestado" tone="ink" value={tb || null} />
        <Kpi label="Gasto real" tone="expense" value={tr} />
        <Kpi label="Consumido" format="pct" tone={tr > tb ? 'expense' : 'income'} value={tb ? tr / tb : null} />
        <Kpi label={mode === 'mes' ? 'Previsión al cierre del mes' : 'Previsión al cierre del ejercicio'} tone="ink" value={tf} hint={mode === 'mes' ? 'Proyección lineal por días transcurridos' : 'Real acumulado + presupuesto de los meses restantes'} />
      </div>
      <Card title="Real frente a presupuesto por categoría">
        {rows.length ? (
          <div className="overflow-x-auto"><table className="w-full min-w-[720px]">
            <thead><tr><th className="th">Categoría</th><th className="th text-right">Presupuesto</th><th className="th text-right">Real</th><th className="th w-48">Consumido</th><th className="th text-right">Desviación</th><th className="th text-right">Previsión</th></tr></thead>
            <tbody>{rows.sort((a, b) => b.real - a.real).map((r) => (
              <tr key={r.c.id} className="border-t border-slate-100 dark:border-white/5">
                <td className="td"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: r.c.color }} />{r.c.name}</td>
                <td className="td text-right">{editable ? <input key={`${r.c.id}-${mode}-${month}`} className="input num !w-28 text-right" type="number" defaultValue={Math.round(r.budget) || ''} onBlur={(e) => setBudget(r.c.id, Number(e.target.value) || 0)} /> : <span className="num">{fmtEUR(r.budget || null)}</span>}</td>
                <td className="td num text-right">{fmtEUR(r.real)}</td>
                <td className="td"><div className="flex items-center gap-2"><Progress value={r.pct} /><span className="num w-12 text-right text-xs">{r.pct == null ? '—' : fmtPct(r.pct)}</span></div></td>
                <td className={`td num text-right ${r.dev == null ? '' : r.dev > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{r.dev == null ? '—' : fmtEUR(r.dev)}</td>
                <td className="td num text-right text-slate-500">{fmtEUR(r.forecast)}{r.budget && r.forecast > r.budget * 1.05 ? <Badge tone="rose">exceso</Badge> : null}</td>
              </tr>))}</tbody>
          </table></div>
        ) : <Empty>No hay presupuesto ni gasto en este periodo.{editable && ' Usa «Generar desde media 12 m» para empezar.'}</Empty>}
      </Card>
      <Card title="Gastos extraordinarios previstos" action={<button className="btn-primary" onClick={() => setPe({ id: uid(), date: todayISO(), concept: '', amount: 0 })}>Añadir</button>}>
        {planned.length ? planned.map((p) => (
          <div key={p.id} className="flex items-center justify-between border-t border-slate-100 py-2 text-sm first:border-0 dark:border-white/5">
            <span><span className="num mr-3 text-slate-500">{p.date}</span>{p.concept} <span className="text-xs text-slate-500">{model.catName(p.categoryId)}</span></span>
            <span className="flex items-center gap-2"><b className="num">{fmtEUR(p.amount)}</b><button className="btn-ghost" onClick={() => setPe(p)}>Editar</button></span>
          </div>
        )) : <Empty>Sin gastos extraordinarios planificados.</Empty>}
        {planned.length > 0 && <p className="mt-2 text-right text-sm">Total previsto: <b className="num">{fmtEUR(planned.reduce((s, p) => s + p.amount, 0))}</b></p>}
      </Card>
      <Modal open={!!pe} title="Gasto extraordinario previsto" onClose={() => setPe(null)}>
        {pe && <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => { e.preventDefault(); await save('plannedExpenses', pe, `Previsto: ${pe.concept}`); setPe(null); }}>
          <Field label="Fecha"><input className="input" type="date" value={pe.date} onChange={(e) => setPe({ ...pe, date: e.target.value })} required /></Field>
          <Field label="Importe (€)"><input className="input" type="number" step="0.01" value={pe.amount || ''} onChange={(e) => setPe({ ...pe, amount: Number(e.target.value) })} required /></Field>
          <Field label="Concepto" className="col-span-2"><input className="input" value={pe.concept} onChange={(e) => setPe({ ...pe, concept: e.target.value })} required /></Field>
          <Field label="Categoría" className="col-span-2"><select className="input" value={pe.categoryId ?? ''} onChange={(e) => setPe({ ...pe, categoryId: e.target.value || undefined })}><option value="">—</option>{expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <div className="col-span-2 flex justify-between pt-2">
            <button type="button" className="btn-danger" onClick={async () => { await remove('plannedExpenses', pe.id); setPe(null); }}>Eliminar</button>
            <button className="btn-primary">Guardar</button>
          </div>
        </form>}
      </Modal>
    </div>
  );
}

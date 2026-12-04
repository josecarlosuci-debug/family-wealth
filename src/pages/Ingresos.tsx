import { SCOPE_LABEL } from '../types';
import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Card, Kpi, PageHeader, Seg } from '../components/ui';
import { Chart, COLORS, eurAxis, type EOption } from '../components/Chart';
import type { Model } from '../engine/metrics';
import { fmtEUR, fmtPct, MONTHS_SHORT, ym, type YM } from '../lib/format';

const INCOME_TYPE_LABEL: Record<string, string> = {
  salario: 'Salarios', actividad_profesional: 'Actividad profesional', extraordinario: 'Extraordinarios', dividendos: 'Dividendos',
  intereses: 'Intereses', rentas_inmobiliarias: 'Rentas inmobiliarias', otros: 'Otros ingresos',
};

export default function Ingresos() {
  const { model, month } = useStore();
  if (!model || !month) return null;
  return <Inner model={model} month={month} />;
}

function Inner({ model, month }: { model: Model; month: YM }) {
  const years = [...new Set(model.months.map((m) => Number(m.slice(0, 4))))];
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const tx = model.transactions().filter((t) => t.kind === 'ingreso');
  const ofYear = (y: number) => tx.filter((t) => t.date.startsWith(String(y)));
  const cur = ofYear(year), prev = ofYear(year - 1);
  const sum = (a: typeof tx) => a.reduce((s, t) => s + t.amount, 0);
  const total = sum(cur);
  const passive = sum(cur.filter((t) => model.cat(t.categoryId)?.passive));
  const extra = sum(cur.filter((t) => t.extraordinary));
  const memberName = (id?: string) => model.d.members.find((m) => m.id === id)?.name ?? 'Común (sin asignar)';
  const byMember = new Map<string, number>();
  for (const t of cur) byMember.set(memberName(t.memberId), (byMember.get(memberName(t.memberId)) ?? 0) + t.amount);
  const byType = new Map<string, number>();
  for (const t of cur) { const k = INCOME_TYPE_LABEL[model.cat(t.categoryId)?.incomeType ?? 'otros']; byType.set(k, (byType.get(k) ?? 0) + t.amount); }
  const cats = [...new Set(cur.map((t) => t.categoryId ?? '_'))];
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const [view, setView] = useState<'cat' | 'member'>('cat');

  const stackOpt = useMemo<EOption>(() => {
    const keys = view === 'cat' ? cats : [...byMember.keys()];
    return {
      legend: { top: 0, type: 'scroll' },
      xAxis: { type: 'category', data: MONTHS_SHORT },
      yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
      series: keys.map((k) => ({
        name: view === 'cat' ? model.catName(k) : k, type: 'bar', stack: 'i',
        itemStyle: { color: view === 'cat' ? model.cat(k)?.color : undefined },
        data: months.map((m) => { const v = cur.filter((t) => ym(t.date) === m && (view === 'cat' ? (t.categoryId ?? '_') === k : memberName(t.memberId) === k)).reduce((s, t) => s + t.amount, 0); return v || null; }),
      })),
    };
  }, [model, year, view]);

  const annualOpt = useMemo<EOption>(() => ({
    legend: { top: 0 },
    xAxis: { type: 'category', data: years.map(String) },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    series: [
      { name: 'Recurrentes', type: 'bar', stack: 'a', data: years.map((y) => sum(ofYear(y).filter((t) => !t.extraordinary))), itemStyle: { color: COLORS.income } },
      { name: 'Extraordinarios', type: 'bar', stack: 'a', data: years.map((y) => sum(ofYear(y).filter((t) => t.extraordinary))), itemStyle: { color: '#86efac' } },
    ],
  }), [model]);

  const pieOpt = useMemo<EOption>(() => ({
    tooltip: { trigger: 'item', valueFormatter: (v) => fmtEUR(v as number) },
    legend: { bottom: 0, type: 'scroll' },
    series: [{ type: 'pie', radius: ['45%', '72%'], center: ['50%', '45%'], label: { formatter: '{d}%' }, data: [...byType].map(([name, value]) => ({ name, value })) }],
  }), [model, year]);

  return (
    <div className="space-y-5">
      <PageHeader title="Ingresos" subtitle={`Excluye transferencias internas (reparto de ingresos de la hoja común hacia ${SCOPE_LABEL.jc})`}>
        <Seg value={String(year)} onChange={(v) => setYear(Number(v))} options={years.map((y) => [String(y), String(y)] as [string, string])} />
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label={`Ingresos ${year}`} tone="income" value={total || null} prevYear={sum(prev) || null} />
        <Kpi label="Media mensual" tone="income" value={total ? total / new Set(cur.map((t) => ym(t.date))).size : null} />
        <Kpi label="Rentas pasivas" tone="income" value={passive} prevYear={sum(prev.filter((t) => model.cat(t.categoryId)?.passive))} />
        <Kpi label="Extraordinarios" tone="ink" value={extra} hint="Devoluciones, ventas, regalos, devolución IRPF" />
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Evolución mensual" action={<Seg value={view} onChange={setView} options={[['cat', 'Por fuente'], ['member', 'Por miembro']]} />}><Chart option={stackOpt} height={320} /></Card>
        <Card title="Distribución por tipo"><Chart option={pieOpt} height={320} /></Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Evolución anual" subtitle="Recurrentes frente a extraordinarios"><Chart option={annualOpt} height={260} /></Card>
        <Card className="xl:col-span-2" title="Peso de cada fuente">
          <table className="w-full">
            <thead><tr><th className="th">Fuente</th><th className="th text-right">{year}</th><th className="th text-right">Peso</th><th className="th text-right">{year - 1}</th><th className="th text-right">Variación</th></tr></thead>
            <tbody>
              {cats.map((k) => ({ k, v: sum(cur.filter((t) => (t.categoryId ?? '_') === k)), p: sum(prev.filter((t) => (t.categoryId ?? '_') === k)) })).sort((a, b) => b.v - a.v).map(({ k, v, p }) => (
                <tr key={k} className="border-t border-slate-100 dark:border-white/5">
                  <td className="td"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: model.cat(k)?.color }} />{model.catName(k)}{model.cat(k)?.passive && <span className="ml-2 text-[10px] text-sky-600">pasivo</span>}</td>
                  <td className="td num text-right">{fmtEUR(v)}</td>
                  <td className="td num text-right">{fmtPct(v / total)}</td>
                  <td className="td num text-right text-slate-500">{p ? fmtEUR(p) : '—'}</td>
                  <td className="td num text-right">{p ? fmtPct((v - p) / p) : '—'}</td>
                </tr>
              ))}
              <tr className="border-t border-slate-200 font-semibold dark:border-white/10"><td className="td">Por miembro</td><td className="td" colSpan={4}>{[...byMember].map(([k, v]) => <span key={k} className="mr-4 num">{k}: {fmtEUR(v)} ({fmtPct(v / total)})</span>)}</td></tr>
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

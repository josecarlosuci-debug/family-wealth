import { SCOPE_LABEL } from '../types';
import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Kpi, PageHeader, Seg } from '../components/ui';
import { Chart, COLORS, eurAxis, type EOption } from '../components/Chart';
import type { Model } from '../engine/metrics';
import { fmtEUR, fmtPct, MONTHS_SHORT, ym, ymAdd, ymLabel, ymRange, type YM } from '../lib/format';
import { normLabel } from '../engine/classify';
import type { Transaction } from '../types';

export default function Gastos() {
  const { model, month } = useStore();
  if (!model || !month) return null;
  return <Inner model={model} month={month} />;
}

const isExpense = (t: Transaction) => t.kind === 'gasto';
const conceptKey = (t: Transaction) => normLabel((t.originalLabel ?? t.concept).split('(')[0]).replace(/[\d.,€]+/g, '').trim();

function Inner({ model, month }: { model: Model; month: YM }) {
  const years = [...new Set(model.months.map((m) => Number(m.slice(0, 4))))];
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const all = model.transactions().filter(isExpense);
  const cur = all.filter((t) => t.date.startsWith(String(year)));
  const fy = model.sumFlows(model.yearMonths(year));
  const fp = model.sumFlows(model.yearMonths(year - 1));
  const sum = (a: Transaction[]) => a.reduce((s, t) => s + t.amount, 0);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const catIds = Object.entries(fy?.byCat ?? {}).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const name = (k: string) => (k === '_intereses' ? 'Intereses de deuda' : model.catName(k));
  const color = (k: string) => (k === '_intereses' ? '#7f1d1d' : model.cat(k)?.color);
  const [chart, setChart] = useState<'stack' | 'heat'>('stack');

  const donut = useMemo<EOption>(() => ({
    tooltip: { trigger: 'item', valueFormatter: (v) => fmtEUR(v as number) },
    legend: { type: 'scroll', bottom: 0, textStyle: { fontSize: 11 } },
    series: [{ type: 'pie', radius: ['45%', '72%'], center: ['50%', '44%'], label: { show: false }, itemStyle: { borderRadius: 5 }, data: catIds.map((k) => ({ name: name(k), value: fy!.byCat[k], itemStyle: { color: color(k) } })) }],
  }), [model, year]);

  const stack = useMemo<EOption>(() => ({
    legend: { top: 0, type: 'scroll' },
    xAxis: { type: 'category', data: MONTHS_SHORT },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    series: catIds.map((k) => ({ name: name(k), type: 'bar', stack: 'g', itemStyle: { color: color(k) }, data: months.map((m) => model.flow(m)?.byCat[k] ?? null) })),
  }), [model, year]);

  const heat = useMemo<EOption>(() => {
    const data: [number, number, number | null][] = [];
    catIds.forEach((k, y) => months.forEach((m, x) => data.push([x, y, model.flow(m)?.byCat[k] ?? null])));
    const max = Math.max(...data.map((d) => d[2] ?? 0));
    return {
      tooltip: { trigger: 'item', formatter: (p: any) => `${name(catIds[p.value[1]])}<br/>${MONTHS_SHORT[p.value[0]]} ${year}: <b>${fmtEUR(p.value[2])}</b>` },
      grid: { left: 8, right: 8, top: 8, bottom: 40, containLabel: true },
      xAxis: { type: 'category', data: MONTHS_SHORT, splitArea: { show: true } },
      yAxis: { type: 'category', data: catIds.map(name), axisLabel: { fontSize: 10, width: 170, overflow: 'truncate' } },
      visualMap: { min: 0, max, calculable: true, orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 120, inRange: { color: ['#fff7ed', '#fdba74', '#ea580c', '#7c2d12'] }, formatter: (v: any) => eurAxis(v) },
      series: [{ type: 'heatmap', data, label: { show: false } }],
    };
  }, [model, year]);

  const yoy = useMemo<EOption>(() => ({
    legend: { top: 0 },
    tooltip: { trigger: 'axis', valueFormatter: (v) => fmtEUR(v as number) },
    xAxis: { type: 'category', data: MONTHS_SHORT },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    series: [year - 1, year].map((y, i) => ({ name: String(y), type: 'bar', itemStyle: { color: i ? COLORS.expense : '#fda4af' }, data: Array.from({ length: 12 }, (_, j) => model.flow(`${y}-${String(j + 1).padStart(2, '0')}`)?.expense ?? null) })),
  }), [model, year]);

  // Crecimiento por categoría (interanual, mismos meses con datos)
  const growth = catIds.map((k) => {
    const c = fy?.byCat[k] ?? 0;
    const p = fp?.byCat[k] ?? 0;
    return { k, c, p, g: p ? (c - p) / p : null };
  }).sort((a, b) => (b.c - b.p) - (a.c - a.p));

  // Desviaciones del mes seleccionado frente a la media de los 12 meses previos
  const prev12 = ymRange(ymAdd(month, -12), ymAdd(month, -1)).filter((m) => model.flows.has(m));
  const fm = model.flow(month);
  const deviations = Object.entries(fm?.byCat ?? {}).map(([k, v]) => {
    const avg = prev12.reduce((s, m) => s + (model.flow(m)?.byCat[k] ?? 0), 0) / (prev12.length || 1);
    return { k, v, avg, d: v - avg, r: avg ? (v - avg) / avg : null };
  }).filter((x) => x.d > 150 && (x.r == null || x.r > 0.3)).sort((a, b) => b.d - a.d);

  // Pagos recurrentes inferidos (últimos 12 meses)
  const last12 = ymRange(ymAdd(month, -11), month);
  const rec = new Map<string, { label: string; months: Set<string>; total: number; cat?: string; scope: string }>();
  for (const t of all.filter((t) => last12.includes(ym(t.date)))) {
    const k = `${t.scope}|${conceptKey(t)}`;
    if (!rec.has(k)) rec.set(k, { label: (t.originalLabel ?? t.concept).split('(')[0].trim(), months: new Set(), total: 0, cat: t.categoryId, scope: t.scope });
    const r = rec.get(k)!;
    r.months.add(ym(t.date)); r.total += t.amount;
  }
  const recurrent = [...rec.values()].filter((r) => r.months.size >= 3).sort((a, b) => b.total / b.months.size - a.total / a.months.size);

  return (
    <div className="space-y-5">
      <PageHeader title="Gastos" subtitle="Gastos de consumo e intereses. La amortización de principal, las inversiones y las compras de activos no son gasto.">
        <Seg value={String(year)} onChange={(v) => setYear(Number(v))} options={years.map((y) => [String(y), String(y)] as [string, string])} />
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label={`Gasto ${year}`} tone="expense" value={fy?.expense} prevYear={fp?.expense} invert />
        <Kpi label="Fijos" tone="expense" value={fy?.fixed} prevYear={fp?.fixed} invert />
        <Kpi label="Variables" tone="expense" value={fy?.variable} prevYear={fp?.variable} invert />
        <Kpi label="Esenciales" tone="expense" value={fy?.essential} prevYear={fp?.essential} invert />
        <Kpi label="Discrecionales" tone="expense" value={fy?.discretionary} prevYear={fp?.discretionary} invert />
        <Kpi label="Extraordinarios" tone="ink" value={fy?.extraordinary} prevYear={fp?.extraordinary} invert />
      </div>
      {model.scope === 'todo' && fy && <p className="text-xs text-slate-500">Familiares (común): <b className="num">{fmtEUR(fy.byScope.comun.expense)}</b> · Individuales de {SCOPE_LABEL.jc}: <b className="num">{fmtEUR(fy.byScope.jc.expense)}</b> · Recurrentes vs extraordinarios: <b className="num">{fmtEUR(sum(cur.filter((t) => !t.extraordinary)))}</b> / <b className="num">{fmtEUR(sum(cur.filter((t) => t.extraordinary)))}</b></p>}
      <div className="grid gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-2" title="Distribución por categoría"><Chart option={donut} height={340} /></Card>
        <Card className="xl:col-span-3" title="Evolución por categoría" action={<Seg value={chart} onChange={setChart} options={[['stack', 'Barras'], ['heat', 'Mapa de calor']]} />}>
          <Chart option={chart === 'stack' ? stack : heat} height={chart === 'heat' ? Math.max(340, catIds.length * 22 + 60) : 340} />
        </Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={`Comparativa interanual ${year - 1} / ${year}`}><Chart option={yoy} height={280} /></Card>
        <Card title={`Desviaciones en ${ymLabel(month)}`} subtitle="Categorías por encima de su media de los 12 meses anteriores (> 30 % y > 150 €)">
          {deviations.length ? deviations.map((d) => (
            <div key={d.k} className="flex items-center justify-between border-t border-slate-100 py-1.5 text-sm first:border-0 dark:border-white/5">
              <span>{name(d.k)}</span>
              <span className="num text-right"><b>{fmtEUR(d.v)}</b> <span className="text-xs text-slate-500">media {fmtEUR(d.avg)}</span> <Badge tone="rose">+{d.r == null ? 'nuevo' : fmtPct(d.r)}</Badge></span>
            </div>
          )) : <p className="text-sm text-slate-500">Sin desviaciones relevantes.</p>}
        </Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Categorías con mayor crecimiento" subtitle={`${year} frente a ${year - 1} (importe anual; el año en curso puede estar incompleto)`}>
          <table className="w-full"><thead><tr><th className="th">Categoría</th><th className="th text-right">{year - 1}</th><th className="th text-right">{year}</th><th className="th text-right">Var.</th></tr></thead>
            <tbody>{growth.slice(0, 12).map((g) => (
              <tr key={g.k} className="border-t border-slate-100 dark:border-white/5"><td className="td">{name(g.k)}</td><td className="td num text-right text-slate-500">{fmtEUR(g.p)}</td><td className="td num text-right">{fmtEUR(g.c)}</td>
                <td className={`td num text-right ${g.c > g.p ? 'text-rose-600' : 'text-emerald-600'}`}>{g.g == null ? 'nuevo' : fmtPct(g.g)}</td></tr>))}</tbody></table>
        </Card>
        <Card title="Calendario de pagos recurrentes" subtitle="Conceptos presentes en 3 o más de los últimos 12 meses">
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full"><thead className="sticky top-0 bg-white dark:bg-[#121a2f]"><tr><th className="th">Concepto</th><th className="th">Periodicidad</th><th className="th text-right">Importe medio</th><th className="th">Meses</th></tr></thead>
              <tbody>{recurrent.map((r) => (
                <tr key={r.scope + r.label} className="border-t border-slate-100 dark:border-white/5">
                  <td className="td">{r.label}{r.scope === 'jc' && <Badge tone="indigo">{SCOPE_LABEL.jc}</Badge>}</td>
                  <td className="td text-xs">{r.months.size >= 10 ? 'Mensual' : r.months.size >= 5 ? 'Frecuente' : 'Periódico'}</td>
                  <td className="td num text-right">{fmtEUR(r.total / r.months.size)}</td>
                  <td className="td"><div className="flex gap-0.5">{last12.map((m) => <span key={m} title={ymLabel(m)} className={`h-3 w-2 rounded-sm ${r.months.has(m) ? 'bg-rose-400' : 'bg-slate-200 dark:bg-white/10'}`} />)}</div></td>
                </tr>))}</tbody></table>
          </div>
        </Card>
      </div>
    </div>
  );
}

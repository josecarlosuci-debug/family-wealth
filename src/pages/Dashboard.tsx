import { NAMES, SCOPE_LABEL } from '../types';
import { useMemo } from 'react';
import { useStore } from '../store';
import { Card, Kpi, Notice, PageHeader, Badge } from '../components/ui';
import { Chart, COLORS, eurAxis, type EOption } from '../components/Chart';
import { compare, sv, rate, cf, val, inc, wealthMonth, DataNotes, monthAxis } from './common';
import { ASSET_CLASS_LABEL, DEFAULT_THRESHOLDS, Model, savings, indicators } from '../engine/metrics';
import { fmtEUR, ymAdd, ymLabel, type YM } from '../lib/format';
import type { Settings } from '../types';

export default function Dashboard() {
  const { model, month, settings } = useStore();
  if (!model || !month) return null;
  return <DashboardInner model={model} month={month} settings={settings} />;
}

function DashboardInner({ model, month, settings }: { model: Model; month: YM; settings?: Settings }) {
  const c = compare(model, month);
  const wm = wealthMonth(model, month);
  const w = wm ? model.wealth(wm) : null;
  const wPm = wm ? model.wealth(ymAdd(wm, -1)) : null;
  const wPy = wm ? model.wealth(ymAdd(wm, -12)) : null;
  const ind = indicators(model, month, settings);
  // Vista familiar completa (bienes y deudas en copropiedad al 100 %), solo en «Total»
  const shared = model.scope === 'todo' && [...model.assets(), ...model.liabilities()].some((x) => model.share(x) < 1);
  const full = shared && wm ? new Model({ ...model.d, settings: { ...(model.d.settings ?? { id: 'settings', theme: 'system', thresholds: DEFAULT_THRESHOLDS }), applyOwnership: false } as Settings }, 'todo').wealth(wm) : null;
  const I = (k: string) => ind.find((i) => i.key === k)?.value ?? null;
  const months = model.months.filter((m) => m <= month).slice(-24);

  const flowsOpt = useMemo<EOption>(() => ({
    legend: { top: 0, data: ['Ingresos', 'Gastos', 'Ahorro neto'] },
    xAxis: { type: 'category', data: monthAxis(months) },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    dataZoom: [{ type: 'inside' }],
    series: [
      { name: 'Ingresos', type: 'bar', data: months.map((m) => { const f = model.flow(m); return f ? f.income + f.internalIn : null; }), itemStyle: { color: COLORS.income, borderRadius: [3, 3, 0, 0] } },
      { name: 'Gastos', type: 'bar', data: months.map((m) => model.flow(m)?.expense ?? null), itemStyle: { color: COLORS.expense, borderRadius: [3, 3, 0, 0] } },
      { name: 'Ahorro neto', type: 'line', smooth: true, data: months.map((m) => { const f = model.flow(m); return f ? savings(f) : null; }), itemStyle: { color: COLORS.net }, lineStyle: { width: 2.5 } },
    ],
  }), [model, month]);

  const wealthOpt = useMemo<EOption>(() => {
    const ms = model.wealthMonths;
    const W = ms.map((m) => model.wealth(m));
    return {
      legend: { top: 0 },
      xAxis: { type: 'category', data: monthAxis(ms), boundaryGap: false },
      yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
      dataZoom: [{ type: 'inside' }],
      series: [
        { name: 'Liquidez', type: 'line', stack: 'a', areaStyle: { opacity: 0.85 }, symbol: 'none', data: W.map((x) => x.liquid), itemStyle: { color: '#7dd3fc' } },
        { name: 'Inversiones', type: 'line', stack: 'a', areaStyle: { opacity: 0.85 }, symbol: 'none', data: W.map((x) => x.financial - x.liquid), itemStyle: { color: COLORS.asset } },
        { name: 'Inmuebles y vehículos', type: 'line', stack: 'a', areaStyle: { opacity: 0.6 }, symbol: 'none', data: W.map((x) => (x.missingRealAssets.length ? null : x.realEstate + x.personalUse)), itemStyle: { color: '#a5b4fc' } },
        { name: 'Deuda', type: 'line', symbol: 'none', data: W.map((x) => (x.liabilities ? -x.liabilities : null)), itemStyle: { color: COLORS.liability }, lineStyle: { type: 'dashed' } },
        { name: 'Patrimonio neto', type: 'line', symbol: 'circle', symbolSize: 7, data: W.map((x) => (x.missingRealAssets.length ? null : x.net)), itemStyle: { color: COLORS.net }, lineStyle: { width: 3 } },
      ],
    };
  }, [model]);

  const sankeyOpt = useMemo<EOption | null>(() => {
    const f = c.ytd;
    if (!f || !f.income) return null;
    const nodes = new Map<string, string>();
    const links: { source: string; target: string; value: number }[] = [];
    const add = (n: string, col: string) => nodes.set(n, col);
    add('Ingresos', COLORS.income);
    for (const [cid, v] of Object.entries(f.incomeByCat)) { const n = `${model.catName(cid)} `; add(n, model.cat(cid)?.color ?? COLORS.income); links.push({ source: n, target: 'Ingresos', value: v }); }
    if (f.internalIn) { add('Asignación desde común', COLORS.muted); links.push({ source: 'Asignación desde común', target: 'Ingresos', value: f.internalIn }); }
    const top = Object.entries(f.byCat).sort((a, b) => b[1] - a[1]);
    const shown = top.slice(0, 9);
    const rest = top.slice(9).reduce((s, [, v]) => s + v, 0);
    add('Gastos', COLORS.expense);
    links.push({ source: 'Ingresos', target: 'Gastos', value: f.expense });
    for (const [cid, v] of shown) { const n = cid === '_intereses' ? 'Intereses de deuda' : model.catName(cid); add(n, model.cat(cid)?.color ?? COLORS.expense); links.push({ source: 'Gastos', target: n, value: v }); }
    if (rest > 0) { add('Resto de gastos', COLORS.muted); links.push({ source: 'Gastos', target: 'Resto de gastos', value: rest }); }
    const debt = f.principal + f.debtUnsplit;
    if (debt) { add('Amortización de deuda', COLORS.liability); links.push({ source: 'Ingresos', target: 'Amortización de deuda', value: debt }); }
    if (f.internalOut) { add(`Asignación a ${SCOPE_LABEL.jc}`, COLORS.muted); links.push({ source: 'Ingresos', target: `Asignación a ${SCOPE_LABEL.jc}`, value: f.internalOut }); }
    const remaining = f.income + f.internalIn - f.expense - debt - f.internalOut;
    if (remaining > 0) { add('Excedente (ahorro e inversión)', COLORS.net); links.push({ source: 'Ingresos', target: 'Excedente (ahorro e inversión)', value: remaining }); }
    return {
      tooltip: { trigger: 'item', valueFormatter: (v) => fmtEUR(v as number) },
      series: [{
        type: 'sankey', left: 4, right: 150, top: 10, bottom: 10, nodeGap: 10, emphasis: { focus: 'adjacency' }, layoutIterations: 0,
        data: [...nodes].map(([name, color]) => ({ name, itemStyle: { color } })), links,
        lineStyle: { color: 'gradient', opacity: 0.35 }, label: { fontSize: 11 },
      }],
    };
  }, [model, month]);

  const donutOpt = useMemo<EOption | null>(() => {
    if (!w) return null;
    const data = Object.entries(w.byClass).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ name: ASSET_CLASS_LABEL[k as keyof typeof ASSET_CLASS_LABEL], value: v }));
    return {
      tooltip: { trigger: 'item', valueFormatter: (v) => fmtEUR(v as number) },
      legend: { type: 'scroll', orient: 'vertical', right: 0, top: 'middle', textStyle: { fontSize: 11 } },
      series: [{ type: 'pie', radius: ['52%', '78%'], center: ['32%', '50%'], itemStyle: { borderRadius: 6, borderColor: 'transparent', borderWidth: 2 }, label: { show: false }, data }],
    };
  }, [w]);

  const essentialAvg = (() => { const l = model.lastN(month, 12); const f = model.sumFlows(l); return f && l.length ? f.essential / l.length : null; })();
  const mortgage = model.liabilities().find((l) => l.type === 'hipoteca');

  return (
    <div className="space-y-5">
      <PageHeader title="Resumen financiero" subtitle={`Flujos de ${ymLabel(month)} · Balance a ${wm ? ymLabel(wm) : 'sin datos'}`} />
      <DataNotes model={model} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label={model.scope === 'jc' ? 'Ingresos + asignación común' : 'Ingresos del mes'} tone="income" value={inc(c.m)} prevMonth={inc(c.pm)} prevYear={inc(c.py)} />
        <Kpi label="Gastos del mes" tone="expense" value={val(c.m, 'expense')} prevMonth={val(c.pm, 'expense')} prevYear={val(c.py, 'expense')} invert />
        <Kpi label="Ahorro neto del mes" tone="net" value={sv(c.m)} prevMonth={sv(c.pm)} prevYear={sv(c.py)} hint="Ingresos − gastos (incluye intereses; excluye amortización de principal e inversiones)" />
        <Kpi label="Tasa de ahorro" format="pct" tone="net" value={rate(c.m)} prevMonth={rate(c.pm)} prevYear={rate(c.py)} />
        <Kpi label="Flujo de caja" tone="ink" value={cf(c.m)} prevMonth={cf(c.pm)} prevYear={cf(c.py)} hint="Ahorro − amortización de deuda − compras de activos" />
        <Kpi label={`Ingresos ${c.year} (${c.ytdMonths} m)`} tone="income" value={inc(c.ytd)} prevYear={inc(c.ytdPrev)} />
        <Kpi label={`Gastos ${c.year} (${c.ytdMonths} m)`} tone="expense" value={val(c.ytd, 'expense')} prevYear={val(c.ytdPrev, 'expense')} invert />
        <Kpi label={`Ahorro ${c.year}`} tone="net" value={sv(c.ytd)} prevYear={sv(c.ytdPrev)} />
        <Kpi label={`Tasa de ahorro ${c.year}`} format="pct" tone="net" value={rate(c.ytd)} prevYear={rate(c.ytdPrev)} />
        <Kpi label="Meses de autonomía" format="months" value={w && essentialAvg ? w.liquid / essentialAvg : null} hint="Liquidez / gasto esencial medio de 12 meses" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Patrimonio neto" tone="net" value={w && !w.missingRealAssets.length ? w.net : null} prevMonth={wPm && !wPm.missingRealAssets.length ? wPm.net : null} prevYear={wPy && !wPy.missingRealAssets.length ? wPy.net : null}
          badge={w?.liabilitiesIncomplete.length ? <Badge tone="amber">parcial</Badge> : undefined} hint={w?.liabilitiesIncomplete.length ? `Sin saldo: ${w.liabilitiesIncomplete.join(', ')}` : undefined} />
        <Kpi label="Activos totales" tone="asset" value={w?.assets} prevMonth={wPm && !wPm.missingRealAssets.length ? wPm.assets : null} prevYear={wPy && !wPy.missingRealAssets.length ? wPy.assets : null} />
        <Kpi label="Pasivos totales" tone="liability" value={w ? w.liabilities : null} prevMonth={wPm?.liabilities} prevYear={wPy?.liabilities} invert />
        <Kpi label="Liquidez disponible" tone="asset" value={w?.liquid} prevMonth={wPm?.hasData ? wPm.liquid : null} prevYear={wPy?.hasData ? wPy.liquid : null} />
        <Kpi label={mortgage && model.share(mortgage) < 1 ? `Hipoteca pendiente (tu ${Math.round(model.share(mortgage) * 100)} %)` : 'Capital pendiente hipoteca'} tone="liability" value={mortgage && wm ? (() => { const o = model.liabilityAt(mortgage, wm).outstanding; return o == null ? null : o * model.share(mortgage); })() : null} invert hint={mortgage && wm ? `Préstamo completo: ${fmtEUR(model.liabilityAt(mortgage, wm).outstanding)}` : undefined} />
        <Kpi label="Endeudamiento (pasivo/activo)" format="pct" tone="liability" value={I('debtToAssets') ?? (w && w.assets ? w.liabilities / w.assets : null)} invert badge={w?.liabilitiesIncomplete.length ? <Badge tone="amber">parcial</Badge> : undefined} />
      </div>
      {full && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Kpi label="Deuda familiar completa" tone="liability" value={full.liabilities} invert hint={full.byLiability.map((x) => `${x.liability.name}: ${fmtEUR(x.outstanding)}`).join(' · ')} />
          <Kpi label="Endeudamiento familiar" format="pct" tone="liability" value={full.assets ? full.liabilities / full.assets : null} invert hint="Deuda completa / activos con la vivienda al 100 %" />
          <Kpi label="Activos familiares" tone="asset" value={full.assets} />
          <p className="col-span-2 self-center text-xs text-slate-500 md:col-span-3">Hipoteca y préstamo familiar enteros, sobre los activos con la vivienda al 100 %. No incluye lo propio de {NAMES.pareja}. Tus cifras de arriba siguen contando tu parte.</p>
        </div>
      )}
      {wPy?.backfilledAssets.length ? <Notice tone="sky">Para comparar con meses anteriores, {wPy.backfilledAssets.join(', ')} se valora a su última tasación: la variación del patrimonio refleja ahorro, inversiones y amortización de deuda, no la revalorización del inmueble.</Notice> : null}
      {w?.missingRealAssets.length ? <Notice tone="sky">Patrimonio neto no disponible en {ymLabel(wm!)}: falta valoración de {w.missingRealAssets.join(', ')}.</Notice> : null}

      <div className="grid gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Ingresos, gastos y ahorro" subtitle="Últimos 24 meses · arrastra para hacer zoom"><Chart option={flowsOpt} height={320} /></Card>
        <Card className="xl:col-span-2" title="Distribución de activos" subtitle={wm ? ymLabel(wm) : ''}>{donutOpt ? <Chart option={donutOpt} height={320} /> : null}</Card>
      </div>
      <Card title="Evolución patrimonial" subtitle="Activos financieros mensuales; el patrimonio neto aparece cuando hay valoración de vivienda y vehículos"><Chart option={wealthOpt} height={340} /></Card>
      {sankeyOpt && <Card title={`Flujo del dinero ${c.year}`} subtitle={`Acumulado enero–${ymLabel(month)}`}><Chart option={sankeyOpt} height={460} /></Card>}
    </div>
  );
}

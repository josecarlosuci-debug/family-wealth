import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Card, Notice, PageHeader, Seg } from '../components/ui';
import { Chart, COLORS, eurAxis, type EOption } from '../components/Chart';
import { project, SCENARIOS, SCENARIO_LABEL, type ProjectionInputs, type ScenarioKey } from '../engine/projections';
import { ASSET_GROUP, debtService, type Model } from '../engine/metrics';
import { fmtEUR, ymLabel, type YM } from '../lib/format';

const HORIZONS = [1, 5, 10, 15, 20, 30];

export default function Proyecciones() {
  const { model, month } = useStore();
  if (!model || !month) return null;
  return <Inner model={model} month={month} />;
}

function Inner({ model, month }: { model: Model; month: YM }) {
  const last12 = model.lastN(month, 12);
  const f = model.sumFlows(last12);
  const k = 12 / (last12.length || 12);
  const wm = model.lastWealthMonth();
  const w = wm ? model.wealth(wm) : null;
  const mort = model.liabilities().find((l) => l.type === 'hipoteca');
  const startBase: ProjectionInputs = {
    years: 30,
    income: (f?.income ?? 0) * k + (f?.internalIn ?? 0) * k - (f?.internalOut ?? 0) * k,
    expenses: ((f?.expense ?? 0) - (f?.interest ?? 0)) * k,
    financial: w?.financial ?? 0,
    liquid: w?.liquid ?? 0,
    realEstate: w?.realEstate ?? 0,
    vehicles: w?.personalUse ?? 0,
    debt: w?.liabilities ?? 0,
    debtPaymentAnnual: f ? debtService(f) * k : 0,
    debtRate: mort?.annualRate ?? 0,
    passiveIncome: (f?.passive ?? 0) * k,
    extraContribution: 0,
    salaryGrowth: 2.5, inflation: 2.5, expenseGrowth: 2.5, investReturn: 5.5, savingsRateOverride: null, dividendGrowth: 4,
    vehicleDepreciation: 12, realEstateGrowth: 2.5, extraDebtRepayment: 0, liquidTargetMonths: 6,
  };
  const [scenario, setScenario] = useState<ScenarioKey>('base');
  const [real, setReal] = useState(false);
  const [over, setOver] = useState<Partial<ProjectionInputs>>({});
  const inputs = (s: ScenarioKey): ProjectionInputs => ({ ...startBase, ...SCENARIOS[s], ...(s === scenario ? over : {}) });
  const results = useMemo(() => (['conservador', 'base', 'optimista'] as ScenarioKey[]).map((s) => ({ s, rows: project(inputs(s)) })), [scenario, over, model, month]);
  const sel = results.find((r) => r.s === scenario)!.rows;
  const adj = (v: number, d: number) => (real ? v / d : v);
  const cur = inputs(scenario);

  const opt = useMemo<EOption>(() => ({
    legend: { top: 0 },
    xAxis: { type: 'category', data: sel.map((r) => `+${r.year}`), name: 'años' },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    series: results.map(({ s, rows }) => ({
      name: `Patrimonio neto · ${SCENARIO_LABEL[s]}`, type: 'line', symbol: 'none', lineStyle: { width: s === scenario ? 3 : 1.5, type: s === scenario ? 'solid' : 'dashed' },
      itemStyle: { color: s === 'conservador' ? COLORS.liability : s === 'base' ? COLORS.net : COLORS.income }, data: rows.map((r) => adj(r.netWorth, r.deflator)),
    })),
  }), [results, real]);

  const opt2 = useMemo<EOption>(() => ({
    legend: { top: 0 },
    xAxis: { type: 'category', data: sel.map((r) => `+${r.year}`) },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    series: [
      { name: 'Patrimonio financiero', type: 'line', areaStyle: { opacity: 0.15 }, symbol: 'none', data: sel.map((r) => adj(r.financial, r.deflator)), itemStyle: { color: COLORS.asset } },
      { name: 'Liquidez objetivo', type: 'line', symbol: 'none', data: sel.map((r) => adj(r.liquid, r.deflator)), itemStyle: { color: '#7dd3fc' } },
      { name: 'Inmuebles', type: 'line', symbol: 'none', data: sel.map((r) => adj(r.realEstate, r.deflator)), itemStyle: { color: '#a5b4fc' } },
      { name: 'Deuda', type: 'line', symbol: 'none', data: sel.map((r) => adj(r.debt, r.deflator)), itemStyle: { color: COLORS.liability } },
      { name: 'Rentas pasivas anuales', type: 'bar', data: sel.map((r) => adj(r.passive, r.deflator)), itemStyle: { color: COLORS.savings } },
    ],
  }), [sel, real]);

  const slider = (key: keyof ProjectionInputs, label: string, min: number, max: number, step: number, unit = '%') => (
    <label className="block text-xs">
      <span className="flex justify-between text-slate-500"><span>{label}</span><b className="num text-slate-800 dark:text-slate-100">{unit === '€' ? fmtEUR(cur[key] as number) : `${(cur[key] as number).toLocaleString('es-ES')} ${unit}`}</b></span>
      <input type="range" className="w-full" min={min} max={max} step={step} value={cur[key] as number} onChange={(e) => setOver({ ...over, [key]: Number(e.target.value) })} />
    </label>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Proyecciones y simulaciones" subtitle={`Punto de partida: flujos de los 12 meses hasta ${ymLabel(month)} y balance de ${wm ? ymLabel(wm) : '—'}`}>
        <Seg value={scenario} onChange={(s) => { setScenario(s); setOver({}); }} options={[['conservador', 'Conservador'], ['base', 'Base'], ['optimista', 'Optimista']]} />
        <Seg value={real ? 'r' : 'n'} onChange={(v) => setReal(v === 'r')} options={[['n', 'Nominal'], ['r', 'Real (sin inflación)']]} />
      </PageHeader>
      <Notice>Todas las cifras de esta pantalla son <b>estimaciones</b> basadas en las hipótesis indicadas, no datos reales. Parten del ahorro registrado en las hojas, que en 2024-2026 ha sido mayor que el crecimiento observado del patrimonio financiero (ver «Conciliación» en Balance): si ese desfase continúa, los resultados reales serán inferiores. {w?.liabilitiesIncomplete.length ? `Deudas sin saldo no incluidas: ${w.liabilitiesIncomplete.join(', ')}.` : ''} {w?.missingRealAssets.length ? `Activos sin valorar: ${w.missingRealAssets.join(', ')}.` : ''}</Notice>
      <div className="grid gap-5 xl:grid-cols-4">
        <Card className="xl:col-span-3" title="Patrimonio neto estimado por escenario"><Chart option={opt} height={340} /></Card>
        <Card title={`Hipótesis · ${SCENARIO_LABEL[scenario]}`} action={<button className="btn-ghost text-xs" onClick={() => setOver({})}>Restablecer</button>}>
          <div className="space-y-2.5">
            {slider('salaryGrowth', 'Crecimiento salarial', -2, 8, 0.25)}
            {slider('inflation', 'Inflación', 0, 8, 0.25)}
            {slider('expenseGrowth', 'Crecimiento de gastos', -2, 8, 0.25)}
            {slider('investReturn', 'Rentabilidad inversiones', -2, 12, 0.25)}
            {slider('dividendGrowth', 'Crecimiento dividendos', -5, 12, 0.5)}
            {slider('realEstateGrowth', 'Revalorización inmobiliaria', -5, 10, 0.25)}
            {slider('vehicleDepreciation', 'Depreciación vehículos', 0, 30, 1)}
            {slider('debtRate', 'Tipo de interés deuda', 0, 8, 0.1)}
            {slider('extraContribution', 'Aportación periódica extra / año', 0, 50000, 1000, '€')}
            {slider('extraDebtRepayment', 'Amortización anticipada / año', 0, 50000, 1000, '€')}
            <label className="block text-xs"><span className="flex justify-between text-slate-500"><span>Tasa de ahorro fija</span><b>{cur.savingsRateOverride == null ? 'según flujos' : `${cur.savingsRateOverride} %`}</b></span>
              <input type="range" className="w-full" min={0} max={70} step={1} value={cur.savingsRateOverride ?? 0} onChange={(e) => setOver({ ...over, savingsRateOverride: Number(e.target.value) || null })} /></label>
          </div>
        </Card>
      </div>
      <Card title={`Componentes · escenario ${SCENARIO_LABEL[scenario]}`}><Chart option={opt2} height={300} /></Card>
      <Card title="Resultados por horizonte" subtitle={real ? 'Euros constantes de hoy' : 'Euros nominales'}>
        <div className="overflow-x-auto"><table className="w-full min-w-[760px]">
          <thead><tr><th className="th">Horizonte</th><th className="th text-right">Patrimonio neto</th><th className="th text-right">Financiero</th><th className="th text-right">Liquidez</th><th className="th text-right">Deuda</th><th className="th text-right">Rentas pasivas/año</th><th className="th text-right">Conservador</th><th className="th text-right">Optimista</th></tr></thead>
          <tbody>{HORIZONS.map((h) => { const r = sel[h]; const c = results[0].rows[h]; const o = results[2].rows[h]; return (
            <tr key={h} className="border-t border-slate-100 dark:border-white/5"><td className="td font-medium">{h} {h === 1 ? 'año' : 'años'}</td>
              <td className="td num text-right font-semibold">{fmtEUR(adj(r.netWorth, r.deflator))}</td><td className="td num text-right">{fmtEUR(adj(r.financial, r.deflator))}</td><td className="td num text-right">{fmtEUR(adj(r.liquid, r.deflator))}</td><td className="td num text-right">{fmtEUR(adj(r.debt, r.deflator))}</td><td className="td num text-right">{fmtEUR(adj(r.passive, r.deflator))}</td>
              <td className="td num text-right text-slate-500">{fmtEUR(adj(c.netWorth, c.deflator))}</td><td className="td num text-right text-slate-500">{fmtEUR(adj(o.netWorth, o.deflator))}</td></tr>); })}</tbody>
        </table></div>
        <details className="mt-3 text-xs text-slate-500"><summary className="cursor-pointer">Método e hipótesis de partida</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Ingresos iniciales {fmtEUR(startBase.income)}/año; gastos sin intereses {fmtEUR(startBase.expenses)}/año; servicio de deuda {fmtEUR(startBase.debtPaymentAnnual)}/año (anualizados de los últimos {last12.length} meses).</li>
            <li>Patrimonio financiero {fmtEUR(startBase.financial)}, inmuebles {fmtEUR(startBase.realEstate)}, vehículos {fmtEUR(startBase.vehicles)}, deuda {fmtEUR(startBase.debt)}.</li>
            <li>Cada año: el ahorro (ingresos − gastos − intereses) menos la amortización de principal se invierte a la rentabilidad supuesta (media de medio año para las aportaciones). Las rentas pasivas crecen con la tasa de dividendos.</li>
            <li>La liquidez mostrada es el colchón objetivo de {startBase.liquidTargetMonths} meses de gasto dentro del patrimonio financiero. Sin impuestos sobre plusvalías.</li>
            <li>Valor real = nominal / (1 + inflación)<sup>años</sup>. Activos financieros considerados: {model.assets().filter((a) => ASSET_GROUP[a.assetClass] === 'financiero').length}.</li>
          </ul>
        </details>
      </Card>
    </div>
  );
}

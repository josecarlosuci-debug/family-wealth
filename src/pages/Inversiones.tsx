import { SCOPE_LABEL } from '../types';
import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Kpi, Notice, PageHeader } from '../components/ui';
import { Chart, COLORS, eurAxis, type EOption } from '../components/Chart';
import { ASSET_CLASS_LABEL, ASSET_GROUP, LIQUID_CLASSES, type Model } from '../engine/metrics';
import { fmtEUR, fmtPct, MONTHS_SHORT, ym, ymAdd, ymLabel, ymRange, type YM } from '../lib/format';

export default function Inversiones() {
  const { model, month } = useStore();
  if (!model || !month) return null;
  return <Inner model={model} month={month} />;
}

function Inner({ model, month }: { model: Model; month: YM }) {
  const ms = model.wealthMonths;
  const last = model.lastWealthMonth() ?? month;
  const [from, setFrom] = useState<YM>(ms[0] ?? month);
  const [to, setTo] = useState<YM>(last);
  const inv = model.assets().filter((a) => ASSET_GROUP[a.assetClass] === 'financiero' && !LIQUID_CLASSES.includes(a.assetClass));
  const rows = inv.map((a) => {
    const start = model.firstValuedMonth(a.id, from) ?? from;
    const v0 = model.assetValueAt(a, start), v1 = model.assetValueAt(a, to);
    const contrib = model.contributions(a.id, ymAdd(start, 1), to);
    const jumps = model.unrecordedFlowMonths(a.id, start, to);
    const reliable = jumps.length === 0;
    const d = reliable && start < to ? model.dietz([a.id], start, to) : null;
    const months = ymRange(start, to).length - 1;
    const annual = d && Number.isFinite(d.ret) && months >= 12 ? Math.pow(1 + d.ret, 12 / months) - 1 : null;
    return { a, start, v0: v0?.value ?? null, v1: v1?.value ?? null, contrib, gain: d?.gain ?? null, ret: d && Number.isFinite(d.ret) ? d.ret : null, annual, jumps, reliable };
  }).filter((r) => r.v1 != null || r.v0 != null).sort((x, y) => (y.v1 ?? 0) - (x.v1 ?? 0));
  const ok = rows.filter((r) => r.reliable && r.start === from);
  const tot = ok.length ? model.dietz(ok.map((r) => r.a.id), from, to) : null;
  const months = ymRange(from, to).length - 1;
  const totAnnual = tot && Number.isFinite(tot.ret) && months >= 12 ? Math.pow(1 + tot.ret, 12 / months) - 1 : null;
  const v1 = rows.reduce((s, r) => s + (r.v1 ?? 0), 0);
  const v0 = rows.reduce((s, r) => s + (r.v0 ?? 0), 0);

  // Rentas pasivas
  const passiveTx = model.transactions().filter((t) => t.kind === 'ingreso' && model.cat(t.categoryId)?.passive);
  const pm = model.months;
  const passiveByMonth = pm.map((m) => passiveTx.filter((t) => ym(t.date) === m).reduce((s, t) => s + t.amount, 0));
  const last12 = model.lastN(month, 12);
  const f12 = model.sumFlows(last12);
  const passive12 = passiveTx.filter((t) => last12.includes(ym(t.date))).reduce((s, t) => s + t.amount, 0);

  const passiveOpt = useMemo<EOption>(() => ({
    legend: { top: 0 },
    xAxis: { type: 'category', data: pm.map((m) => ymLabel(m, true)) },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    series: [
      { name: 'Rentas pasivas del mes', type: 'bar', data: passiveByMonth, itemStyle: { color: COLORS.savings } },
      { name: 'Media móvil 12 meses', type: 'line', symbol: 'none', smooth: true, data: passiveByMonth.map((_, i) => { const s = passiveByMonth.slice(Math.max(0, i - 11), i + 1); return s.length < 12 ? null : s.reduce((a, b) => a + b, 0) / 12; }), itemStyle: { color: COLORS.net } },
    ],
  }), [model]);

  const calOpt = useMemo<EOption>(() => {
    const years = [...new Set(passiveTx.map((t) => t.date.slice(0, 4)))].sort();
    return {
      legend: { top: 0 },
      xAxis: { type: 'category', data: MONTHS_SHORT },
      yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
      series: years.map((y) => ({ name: y, type: 'bar', data: Array.from({ length: 12 }, (_, i) => passiveTx.filter((t) => t.date.startsWith(`${y}-${String(i + 1).padStart(2, '0')}`)).reduce((s, t) => s + t.amount, 0) || null) })),
    };
  }, [model]);

  const pie = (by: (a: (typeof rows)[number]) => string): EOption => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.v1) m.set(by(r), (m.get(by(r)) ?? 0) + r.v1);
    return {
      tooltip: { trigger: 'item', valueFormatter: (v) => fmtEUR(v as number) },
      legend: { bottom: 0, type: 'scroll', textStyle: { fontSize: 11 } },
      series: [{ type: 'pie', radius: ['45%', '72%'], center: ['50%', '42%'], label: { show: false }, data: [...m].map(([name, value]) => ({ name, value })) }],
    };
  };

  const evo = useMemo<EOption>(() => ({
    legend: { top: 0, type: 'scroll' },
    xAxis: { type: 'category', data: ms.map((m) => ymLabel(m, true)), boundaryGap: false },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    dataZoom: [{ type: 'inside' }],
    series: Object.keys(ASSET_CLASS_LABEL).filter((k) => inv.some((a) => a.assetClass === k)).map((k) => ({
      name: ASSET_CLASS_LABEL[k as keyof typeof ASSET_CLASS_LABEL], type: 'line', stack: 'v', areaStyle: { opacity: 0.8 }, symbol: 'none',
      data: ms.map((m) => inv.filter((a) => a.assetClass === k).reduce((s, a) => s + (model.assetValueAt(a, m)?.value ?? 0), 0)),
    })),
  }), [model]);

  return (
    <div className="space-y-5">
      <PageHeader title="Inversiones y rentas pasivas" subtitle="Rentabilidad separada de las aportaciones (método Dietz modificado)">
        <select className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)}>{ms.filter((m) => m < to).map((m) => <option key={m} value={m}>Desde {ymLabel(m)}</option>)}</select>
        <select className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)}>{ms.filter((m) => m > from).map((m) => <option key={m} value={m}>Hasta {ymLabel(m)}</option>)}</select>
      </PageHeader>
      <Notice tone="sky">Las aportaciones se toman de la sección «Ahorro» de las hojas de gastos. Cuando el valor de una inversión salta más de un 20 % en un mes sin aportación anotada (traspasos desde cuentas, ventas, reembolsos), su rentabilidad se marca como no calculable en lugar de inventarla. Para completarla, registra esos traspasos en «Movimientos» como aportación o retirada. El capital aportado antes de enero de 2024 no consta.</Notice>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi label="Valor actual de las inversiones" tone="asset" value={v1} />
        <Kpi label={`Valor en ${ymLabel(from)}`} tone="ink" value={v0} />
        <Kpi label="Aportaciones registradas" tone="ink" value={rows.reduce((s, r) => s + r.contrib, 0)} />
      </div>
      <Card title="Rentabilidad calculable con rigor" subtitle={`${ok.length} de ${rows.length} inversiones tienen historial completo en el periodo y no presentan traspasos sin anotar`}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="Capital aportado (estas inversiones)" tone="ink" value={tot?.contributions} />
          <Kpi label="Plusvalía / minusvalía" tone={tot && tot.gain < 0 ? 'expense' : 'income'} value={tot?.gain} />
          <Kpi label="Rentabilidad acumulada" format="pct" tone="net" value={tot && Number.isFinite(tot.ret) ? tot.ret : null} />
          <Kpi label="Rentabilidad anualizada" format="pct" tone="net" value={totAnnual} hint="Solo si el periodo es de 12 meses o más" />
        </div>
        <p className="mt-2 text-xs text-slate-500">Incluye: {ok.map((r) => r.a.name).join(', ') || 'ninguna'}.</p>
      </Card>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Rentas pasivas (12 m)" tone="income" value={passive12} hint="Dividendos e intereses registrados como ingreso" />
        <Kpi label="Media mensual" tone="income" value={passive12 / 12} />
        <Kpi label="Gastos cubiertos por rentas pasivas" format="pct" tone="net" value={f12 && f12.expense ? passive12 / f12.expense : null} />
        <Kpi label="Dividendos brutos / netos" tone="ink" value={null} text="Sin dato" hint="El Excel no distingue bruto y neto: los importes registrados se tratan como cobrados (netos)" />
      </div>
      <Card title="Evolución de la cartera por clase de activo"><Chart option={evo} height={300} /></Card>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Distribución por entidad"><Chart option={pie((r) => r.a.institution || 'Sin entidad')} height={280} /></Card>
        <Card title="Distribución por clase de activo"><Chart option={pie((r) => ASSET_CLASS_LABEL[r.a.assetClass])} height={280} /></Card>
      </div>
      <Card title="Detalle por inversión" subtitle={`${ymLabel(from)} → ${ymLabel(to)}`}>
        <div className="overflow-x-auto"><table className="w-full min-w-[820px]">
          <thead><tr><th className="th">Inversión</th><th className="th">Ámbito</th><th className="th text-right">Valor inicial</th><th className="th text-right">Aportado</th><th className="th text-right">Valor actual</th><th className="th text-right">Plusvalía</th><th className="th text-right">Rent. periodo</th><th className="th text-right">Anualizada</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.a.id} className="border-t border-slate-100 dark:border-white/5">
              <td className="td font-medium">{r.a.name} <span className="text-xs text-slate-500">{ASSET_CLASS_LABEL[r.a.assetClass]}</span></td>
              <td className="td text-xs">{r.a.scope === 'jc' ? <Badge tone="indigo">{SCOPE_LABEL.jc}</Badge> : <Badge>Común</Badge>}</td>
              <td className="td num text-right text-slate-500">{fmtEUR(r.v0)}{r.start !== from && <span className="block text-[10px]">desde {ymLabel(r.start, true)}</span>}</td>
              <td className="td num text-right">{r.contrib ? fmtEUR(r.contrib) : '—'}</td>
              <td className="td num text-right font-semibold">{fmtEUR(r.v1)}</td>
              <td className={`td num text-right ${r.gain == null ? 'text-slate-400' : r.gain >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{fmtEUR(r.gain)}</td>
              <td className="td num text-right">{r.reliable ? fmtPct(r.ret) : <span title={`Saltos de valor sin aportación anotada en: ${r.jumps.map((m) => ymLabel(m, true)).join(', ')}`} className="cursor-help text-amber-600">No calculable ⓘ</span>}</td>
              <td className="td num text-right">{r.reliable ? fmtPct(r.annual) : '—'}</td>
            </tr>))}</tbody>
        </table></div>
      </Card>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Evolución de las rentas pasivas"><Chart option={passiveOpt} height={280} /></Card>
        <Card title="Calendario de cobro de dividendos" subtitle="Importe cobrado por mes y año"><Chart option={calOpt} height={280} /></Card>
      </div>
    </div>
  );
}

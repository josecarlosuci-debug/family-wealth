import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Empty, Field, Kpi, Notice, PageHeader } from '../components/ui';
import { Chart, COLORS, eurAxis, type EOption } from '../components/Chart';
import type { Model } from '../engine/metrics';
import { buildSchedule, monthsToRepay, summarize, type ScheduleRow } from '../engine/loan';
import { fmtEUR, fmtPct, todayISO, ymAdd, ymLabel, type YM } from '../lib/format';
import { LiabilityModal, LIAB_LABEL } from './Balance';
import { savings } from '../engine/metrics';

export default function Deuda() {
  const { model, month } = useStore();
  if (!model) return null;
  return <Inner model={model} month={month} />;
}

function Inner({ model, month }: { model: Model; month: YM | null }) {
  const liabs = model.liabilities();
  const [sel, setSel] = useState(liabs.find((l) => l.type === 'hipoteca')?.id ?? liabs[0]?.id);
  const [edit, setEdit] = useState(false);
  const l = liabs.find((x) => x.id === sel);
  const now = todayISO().slice(0, 7);
  const sch = l ? model.schedules.get(l.id) ?? null : null;

  // Situación actual (anclada a saldo observado si existe)
  const cur = l ? model.liabilityAt(l, now) : null;
  const past = sch?.filter((r) => r.month <= now) ?? [];
  const future = sch?.filter((r) => r.month > now) ?? [];
  const paidInterest = past.reduce((s, r) => s + r.interest, 0);
  const amortized = l?.initialAmount != null && cur?.outstanding != null ? l.initialAmount - cur.outstanding : null;
  const remainingMonths = future.length;
  // Cuadro futuro recalculado desde el saldo actual
  const fwd = useMemo(() => (l && cur?.outstanding && l.annualRate != null && remainingMonths ? buildSchedule({ principal: cur.outstanding, annualRate: l.annualRate, months: remainingMonths, startMonth: ymAdd(now, 1), payment: l.monthlyPayment ?? null }) : null), [l, cur?.outstanding, remainingMonths]);
  const futureInterest = fwd ? summarize(fwd).totalInterest : null;
  const house = l?.securedAssetId ? model.d.assets.find((a) => a.id === l.securedAssetId) : undefined;
  const houseVal = house ? model.assetValueAt(house, now)?.value ?? null : null;
  const f12 = month ? model.sumFlows(model.lastN(month, 12)) : null;
  const income12 = f12?.income ?? null;
  const payment = l?.monthlyPayment ?? fwd?.[0]?.payment ?? null;

  // Simulador
  const [amount, setAmount] = useState(20000);
  const [when, setWhen] = useState<YM>(ymAdd(now, 1));
  const [rateDelta, setRateDelta] = useState(0);
  const sim = useMemo(() => {
    if (!fwd || !l || l.annualRate == null || !cur?.outstanding) return null;
    const base = { principal: cur.outstanding, annualRate: l.annualRate + rateDelta, months: remainingMonths, startMonth: ymAdd(now, 1), payment: rateDelta ? null : l.monthlyPayment ?? null };
    const b = buildSchedule(base);
    const run = (amt: number, mode: 'cuota' | 'plazo') => buildSchedule({ ...base, extra: [{ month: when, amount: amt, mode }] });
    const amounts = [...new Set([5000, 10000, 20000, 50000, amount])].sort((a, c) => a - c);
    return {
      base: b, baseSum: summarize(b),
      table: amounts.map((amt) => {
        const c = run(amt, 'cuota'), p = run(amt, 'plazo');
        const sc = summarize(c), sp = summarize(p);
        const newPay = c.find((r) => r.month > when)?.payment ?? 0;
        return { amt, cuota: { save: summarize(b).totalInterest - sc.totalInterest, newPay, end: sc.endMonth }, plazo: { save: summarize(b).totalInterest - sp.totalInterest, months: summarize(b).months - sp.months, end: sp.endMonth } };
      }),
      cuota: run(amount, 'cuota'), plazo: run(amount, 'plazo'),
    };
  }, [fwd, amount, when, rateDelta, l]);
  const wm = model.lastWealthMonth();
  const liquid = wm ? model.wealth(wm).liquid : null;
  const essential = f12 && month ? f12.essential / (model.lastN(month, 12).length || 1) : null;

  const chart = useMemo<EOption | null>(() => {
    if (!sch) return null;
    const years = [...new Set(sch.map((r) => r.month.slice(0, 4)))];
    const by = (y: string, k: keyof ScheduleRow) => sch.filter((r) => r.month.startsWith(y)).reduce((s, r) => s + (r[k] as number), 0);
    return {
      legend: { top: 0 },
      xAxis: { type: 'category', data: years },
      yAxis: [{ type: 'value', axisLabel: { formatter: eurAxis } }, { type: 'value', axisLabel: { formatter: eurAxis }, splitLine: { show: false } }],
      series: [
        { name: 'Principal', type: 'bar', stack: 'p', data: years.map((y) => by(y, 'principal')), itemStyle: { color: COLORS.asset } },
        { name: 'Intereses', type: 'bar', stack: 'p', data: years.map((y) => by(y, 'interest')), itemStyle: { color: COLORS.expense } },
        { name: 'Capital pendiente', type: 'line', yAxisIndex: 1, symbol: 'none', data: years.map((y) => sch.filter((r) => r.month.startsWith(y)).at(-1)?.balance ?? null), itemStyle: { color: COLORS.liability }, lineStyle: { width: 2.5 } },
      ],
    };
  }, [sch]);

  const simChart = useMemo<EOption | null>(() => {
    if (!sim) return null;
    const ms = sim.base.map((r) => r.month);
    const bal = (rows: ScheduleRow[]) => ms.map((m) => rows.find((r) => r.month === m)?.balance ?? 0);
    return {
      legend: { top: 0 },
      xAxis: { type: 'category', data: ms.map((m) => ymLabel(m, true)) },
      yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
      series: [
        { name: 'Sin amortizar', type: 'line', symbol: 'none', data: bal(sim.base), itemStyle: { color: COLORS.muted } },
        { name: 'Reduciendo cuota', type: 'line', symbol: 'none', data: bal(sim.cuota), itemStyle: { color: COLORS.asset } },
        { name: 'Reduciendo plazo', type: 'line', symbol: 'none', data: bal(sim.plazo), itemStyle: { color: COLORS.income } },
      ],
    };
  }, [sim]);

  // Evolución conjunta de toda la deuda pagando solo las cuotas actuales (tu parte, según titularidad)
  const all = useMemo(() => {
    const items = liabs.flatMap((x) => {
      const out = model.liabilityAt(x, now).outstanding;
      if (!out || !x.monthlyPayment || x.annualRate == null) return [];
      const sh = model.share(x);
      const months = monthsToRepay(out, x.annualRate, x.monthlyPayment);
      if (!Number.isFinite(months) || months <= 0) return [];
      const rows = buildSchedule({ principal: out * sh, annualRate: x.annualRate, months, startMonth: ymAdd(now, 1), payment: x.monthlyPayment * sh });
      return [{ l: x, out: out * sh, pay: x.monthlyPayment * sh, rows, sum: summarize(rows) }];
    });
    if (!items.length) return null;
    const last = items.map((i) => i.sum.endMonth ?? now).sort().at(-1)!;
    const years: string[] = [];
    for (let y = Number(now.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) years.push(String(y));
    const balAt = (rows: ScheduleRow[], m: YM, start: number) => (m <= now ? start : rows.filter((r) => r.month <= m).at(-1)?.balance ?? start);
    const at = (m: YM) => items.reduce((acc, i) => acc + balAt(i.rows, m, i.out), 0);
    return { items, years, at, total: items.reduce((a, i) => a + i.out, 0), pay: items.reduce((a, i) => a + i.pay, 0) };
  }, [liabs, model, now]);
  const allChart = useMemo<EOption | null>(() => all && {
    legend: { top: 0 },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: all.years },
    yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
    series: all.items.map((i, k) => ({
      name: i.l.name, type: 'line', stack: 'd', areaStyle: { opacity: 0.5 }, symbol: 'none',
      data: all.years.map((y) => { const m = `${y}-12` as YM; return m <= now ? i.out : i.rows.filter((r) => r.month <= m).at(-1)?.balance ?? 0; }),
      itemStyle: { color: [COLORS.liability, COLORS.expense, COLORS.muted][k % 3] },
    })),
  }, [all, now]);

  if (!liabs.length) return <Empty>No hay pasivos registrados. Añádelos en «Balance patrimonial».</Empty>;
  return (
    <div className="space-y-5">
      <PageHeader title="Hipoteca y gestión de deuda" subtitle="El principal reduce la deuda; solo los intereses son gasto">
        <select className="input !w-auto" value={sel} onChange={(e) => setSel(e.target.value)}>{liabs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <button className="btn-ghost" onClick={() => setEdit(true)}>Editar condiciones</button>
      </PageHeader>
      {all && allChart && (
        <Card title="Cómo baja toda tu deuda pagando las cuotas actuales" subtitle={`Saldo a final de cada año, sin amortizaciones anticipadas · cuotas: ${fmtEUR(all.pay, true)}/mes (tu parte)`}>
          <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Deuda hoy" tone="liability" value={all.total} />
            <Kpi label="En 1 año" tone="liability" value={all.at(ymAdd(now, 12))} />
            <Kpi label="En 5 años" tone="liability" value={all.at(ymAdd(now, 60))} />
            <Kpi label="En 10 años" tone="liability" value={all.at(ymAdd(now, 120))} />
          </div>
          <Chart option={allChart} height={300} />
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[560px]">
            <thead><tr><th className="th">Deuda</th><th className="th text-right">Pendiente hoy</th><th className="th text-right">Cuota</th><th className="th text-right">Intereses que quedan</th><th className="th text-right">Termina</th></tr></thead>
            <tbody>{all.items.map((i) => (
              <tr key={i.l.id} className="border-t border-slate-100 dark:border-white/5">
                <td className="td">{i.l.name}</td><td className="td num text-right">{fmtEUR(i.out)}</td><td className="td num text-right">{fmtEUR(i.pay, true)}</td>
                <td className="td num text-right">{fmtEUR(i.sum.totalInterest)}</td><td className="td text-right">{i.sum.endMonth ? ymLabel(i.sum.endMonth, true) : "—"}</td>
              </tr>))}</tbody>
          </table></div>
        </Card>
      )}
      {l?.incomplete && <Notice><b>Supuestos:</b> {l.assumptions ?? 'faltan condiciones del préstamo.'}</Notice>}
      {!sch && l && <Notice tone="rose">Sin cuadro de amortización: faltan {[l.initialAmount == null && 'importe inicial', l.annualRate == null && 'tipo de interés', l.termMonths == null && 'plazo', !l.startDate && 'fecha de firma'].filter(Boolean).join(', ')}.</Notice>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Kpi label="Capital pendiente" tone="liability" value={cur?.outstanding} />
        <Kpi label="Capital amortizado" tone="asset" value={amortized} />
        <Kpi label="Intereses pagados" tone="expense" value={sch ? paidInterest : null} hint="Según cuadro teórico" />
        <Kpi label="Intereses futuros" tone="expense" value={futureInterest} />
        <Kpi label="Cuota mensual" tone="ink" value={payment} />
        <Kpi label="Cancelación prevista" tone="ink" value={null} text={fwd?.at(-1) ? ymLabel(fwd.at(-1)!.month, true) : 'Sin dato'} />
        <Kpi label="LTV" format="pct" tone="liability" value={houseVal && cur?.outstanding != null ? cur.outstanding / houseVal : null} hint="Capital pendiente / valor de la garantía" />
        <Kpi label="Cuota / ingresos" format="pct" tone="liability" value={payment && income12 ? (payment * 12) / income12 : null} hint="Servicio de esta deuda sobre ingresos de 12 meses" />
      </div>
      {l && <p className="text-xs text-slate-500">{LIAB_LABEL[l.type]} · {l.lender ?? 'entidad sin indicar'} · {l.rateType} · {l.annualRate != null ? `${l.annualRate.toLocaleString('es-ES')} %` : 'tipo sin dato'} · importe inicial {fmtEUR(l.initialAmount)} · {l.termMonths ? `${l.termMonths / 12} años` : 'plazo sin dato'} {cur && <Badge>{cur.source}</Badge>}</p>}
      {chart && <Card title="Cuadro de amortización anual" subtitle="Principal e intereses por año y capital pendiente (eje derecho)"><Chart option={chart} height={300} /></Card>}

      {sim && (
        <Card title="Simulador de amortización anticipada" subtitle="Compara reducir cuota frente a reducir plazo">
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Field label="Importe a amortizar (€)"><input className="input num" type="number" step="1000" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
            <Field label="Mes"><input className="input" type="month" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
            <Field label={`Variación del tipo: ${rateDelta > 0 ? '+' : ''}${rateDelta.toFixed(2)} p.p.`}><input type="range" min={-1.5} max={3} step={0.25} value={rateDelta} onChange={(e) => setRateDelta(Number(e.target.value))} className="w-full" /></Field>
            <div className="text-xs text-slate-500">Impacto en liquidez: <b className="num">{fmtEUR(liquid)}</b> → <b className={`num ${liquid != null && liquid - amount < 0 ? 'text-rose-600' : ''}`}>{fmtEUR(liquid != null ? liquid - amount : null)}</b>{essential ? <span className="block">Autonomía: {((liquid ?? 0) / essential).toFixed(1)} → {(((liquid ?? 0) - amount) / essential).toFixed(1)} meses</span> : null}</div>
          </div>
          {rateDelta !== 0 && <Notice tone="sky">Con el tipo {rateDelta > 0 ? 'al alza' : 'a la baja'} la cuota de referencia pasa a <b className="num">{fmtEUR(sim.base[0]?.payment, true)}</b> e intereses totales a <b className="num">{fmtEUR(sim.baseSum.totalInterest)}</b>.</Notice>}
          <div className="grid gap-5 xl:grid-cols-2">
            <div className="overflow-x-auto"><table className="w-full">
              <thead><tr><th className="th text-right">Importe</th><th className="th text-right">Ahorro intereses (cuota)</th><th className="th text-right">Nueva cuota</th><th className="th text-right">Ahorro intereses (plazo)</th><th className="th text-right">Meses menos</th></tr></thead>
              <tbody>{sim.table.map((r) => (
                <tr key={r.amt} className={`border-t border-slate-100 dark:border-white/5 ${r.amt === amount ? 'bg-indigo-50/60 dark:bg-indigo-500/10' : ''}`}>
                  <td className="td num text-right font-medium">{fmtEUR(r.amt)}</td>
                  <td className="td num text-right">{fmtEUR(r.cuota.save)}</td>
                  <td className="td num text-right">{fmtEUR(r.cuota.newPay, true)}</td>
                  <td className="td num text-right text-emerald-600">{fmtEUR(r.plazo.save)}</td>
                  <td className="td num text-right">{r.plazo.months} <span className="text-xs text-slate-500">({r.plazo.end ? ymLabel(r.plazo.end, true) : ''})</span></td>
                </tr>))}</tbody>
            </table>
              <p className="mt-2 text-xs text-slate-500">Ahorro calculado frente al escenario sin amortización con el mismo tipo. No incluye comisiones de amortización anticipada ni el coste de oportunidad de la liquidez.</p>
            </div>
            <Chart option={simChart!} height={260} />
          </div>
        </Card>
      )}

      {fwd && <Card title="Cuadro de amortización (próximas cuotas)" subtitle="Calculado desde el capital pendiente actual">
        <div className="max-h-96 overflow-auto"><table className="w-full">
          <thead className="sticky top-0 bg-white dark:bg-[#121a2f]"><tr><th className="th">Mes</th><th className="th text-right">Cuota</th><th className="th text-right">Intereses</th><th className="th text-right">Principal</th><th className="th text-right">Pendiente</th></tr></thead>
          <tbody>{fwd.map((r) => <tr key={r.n} className="border-t border-slate-100 dark:border-white/5"><td className="td">{ymLabel(r.month)}</td><td className="td num text-right">{fmtEUR(r.payment, true)}</td><td className="td num text-right text-rose-600">{fmtEUR(r.interest, true)}</td><td className="td num text-right">{fmtEUR(r.principal, true)}</td><td className="td num text-right">{fmtEUR(r.balance, true)}</td></tr>)}</tbody>
        </table></div>
      </Card>}

      <Card title="Evolución del endeudamiento" subtitle="Deuda total por mes y peso del servicio de deuda sobre ingresos">
        <Chart height={260} option={{
          legend: { top: 0 },
          xAxis: { type: 'category', data: model.months.map((m) => ymLabel(m, true)) },
          yAxis: [{ type: 'value', axisLabel: { formatter: eurAxis } }, { type: 'value', axisLabel: { formatter: (v: number) => fmtPct(v) }, splitLine: { show: false } }],
          series: [
            { name: 'Deuda viva', type: 'line', symbol: 'none', areaStyle: { opacity: 0.15 }, data: model.months.map((m) => model.wealth(m).liabilities || null), itemStyle: { color: COLORS.liability } },
            { name: 'Servicio deuda / ingresos', type: 'line', yAxisIndex: 1, symbol: 'none', data: model.months.map((m) => { const f = model.flow(m); return f && f.income ? (f.principal + f.interest + f.debtUnsplit) / f.income : null; }), itemStyle: { color: COLORS.expense }, tooltip: { valueFormatter: (v: any) => fmtPct(v) } },
          ],
        } as EOption} />
        {f12 && <p className="mt-2 text-xs text-slate-500">Últimos 12 meses: intereses {fmtEUR(f12.interest)} (gasto) · principal {fmtEUR(f12.principal)} (reduce deuda, no es gasto) · ahorro neto {fmtEUR(savings(f12))}.</p>}
      </Card>
      <LiabilityModal l={edit && l ? l : null} model={model} onClose={() => setEdit(false)} />
    </div>
  );
}

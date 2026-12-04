import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Field, Kpi, Modal, Notice, PageHeader } from '../components/ui';
import { Chart, COLORS, eurAxis, type EOption } from '../components/Chart';
import { ASSET_CLASS_LABEL, ASSET_GROUP, cashflow, type Model } from '../engine/metrics';
import { fmtEUR, fmtPct, lastDay, todayISO, ymAdd, ymLabel, type YM } from '../lib/format';
import { remove, save } from '../db';
import { uid } from '../lib/id';
import { SCOPE_LABEL, type Asset, type AssetClass, type Liability, type LiabilityType, type Liquidity, type Scope, type Snapshot, type Valuation } from '../types';
import { wealthMonth } from './common';

const LIQ: Record<Liquidity, string> = { inmediata: 'Inmediata', alta: 'Alta (días)', media: 'Media (semanas)', baja: 'Baja (meses)', iliquido: 'Ilíquido' };
const GROUP_LABEL = { financiero: 'Activos financieros', inmobiliario: 'Activos inmobiliarios', uso_personal: 'Bienes de uso personal' };
export const LIAB_LABEL: Record<LiabilityType, string> = { hipoteca: 'Hipoteca', prestamo_personal: 'Préstamo personal', financiacion_vehiculo: 'Financiación vehículo', tarjeta: 'Tarjeta de crédito', otra: 'Otra obligación' };

export default function Balance() {
  const { model, month } = useStore();
  if (!model) return null;
  return <Inner model={model} month={month} />;
}

function Inner({ model, month }: { model: Model; month: YM | null }) {
  const wm = wealthMonth(model, month);
  const w = wm ? model.wealth(wm) : null;
  const [editA, setEditA] = useState<Asset | null>(null);
  const [editL, setEditL] = useState<Liability | null>(null);
  const [valFor, setValFor] = useState<Asset | null>(null);
  const [cmpFrom, setCmpFrom] = useState<YM | null>(null);
  const defScope: Scope = model.scope === 'jc' ? 'jc' : 'comun';
  const fin = w ? w.financial - w.byLiability.filter((l) => !l.liability.securedAssetId).reduce((s, l) => s + (l.outstanding ?? 0), 0) : null;

  const histOpt = useMemo<EOption>(() => {
    const ms = model.wealthMonths;
    const W = ms.map((m) => model.wealth(m));
    return {
      legend: { top: 0 },
      xAxis: { type: 'category', data: ms.map((m) => ymLabel(m, true)) },
      yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
      dataZoom: [{ type: 'inside' }],
      series: [
        { name: 'Activos', type: 'line', symbol: 'none', data: W.map((x) => (x.missingRealAssets.length ? null : x.assets)), itemStyle: { color: COLORS.asset } },
        { name: 'Pasivos', type: 'line', symbol: 'none', data: W.map((x) => x.liabilities || null), itemStyle: { color: COLORS.liability } },
        { name: 'Patrimonio neto', type: 'line', data: W.map((x) => (x.missingRealAssets.length ? null : x.net)), itemStyle: { color: COLORS.net }, lineStyle: { width: 3 } },
        { name: 'Patrimonio financiero', type: 'line', areaStyle: { opacity: 0.15 }, symbol: 'none', data: W.map((x) => x.financial), itemStyle: { color: '#0ea5e9' } },
      ],
    };
  }, [model]);

  const donut = (data: { name: string; value: number }[]): EOption => ({
    tooltip: { trigger: 'item', valueFormatter: (v) => fmtEUR(v as number) },
    legend: { bottom: 0, type: 'scroll', textStyle: { fontSize: 11 } },
    series: [{ type: 'pie', radius: ['48%', '74%'], center: ['50%', '44%'], label: { show: false }, itemStyle: { borderRadius: 5 }, data }],
  });

  const from = cmpFrom ?? (wm ? model.lastWealthMonth(ymAdd(wm, -12)) : null);
  const waterfall = useMemo<EOption | null>(() => {
    if (!w || !from) return null;
    const a = model.wealth(from);
    const steps: [string, number][] = [
      ['Liquidez', w.liquid - a.liquid],
      ['Inversiones', w.financial - w.liquid - (a.financial - a.liquid)],
      ['Inmuebles', w.realEstate - a.realEstate],
      ['Vehículos y bienes', w.personalUse - a.personalUse],
      ['Deuda (reducción +)', a.liabilities - w.liabilities],
    ];
    const start = a.net, end = w.net;
    let acc = start;
    const base: (number | string)[] = ['-'], pos: (number | string)[] = [start], neg: (number | string)[] = ['-'];
    for (const [, v] of steps) {
      if (v >= 0) { base.push(acc); pos.push(v); neg.push('-'); acc += v; }
      else { acc += v; base.push(acc); pos.push('-'); neg.push(-v); }
    }
    base.push('-'); pos.push(end); neg.push('-');
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: any) => ps.filter((p: any) => p.seriesName !== 'base' && p.value !== '-').map((p: any) => `${p.name}: <b>${p.seriesName === 'Disminución' ? '−' : ''}${fmtEUR(p.value)}</b>`).join('<br/>') },
      xAxis: { type: 'category', data: [ymLabel(from, true), ...steps.map((s) => s[0]), wm ? ymLabel(wm, true) : ''], axisLabel: { interval: 0, fontSize: 10 } },
      yAxis: { type: 'value', axisLabel: { formatter: eurAxis } },
      series: [
        { name: 'base', type: 'bar', stack: 'w', itemStyle: { color: 'transparent' }, data: base },
        { name: 'Aumento', type: 'bar', stack: 'w', itemStyle: { color: COLORS.income }, data: pos },
        { name: 'Disminución', type: 'bar', stack: 'w', itemStyle: { color: COLORS.expense }, data: neg },
      ],
    };
  }, [model, wm, from]);

  const saveSnapshot = async () => {
    if (!w || !wm) return;
    const s: Snapshot = { id: `snap_${model.scope}_${wm}`, date: lastDay(wm), note: `Ámbito: ${model.scope}`, assets: w.assets, liabilities: w.liabilities, netWorth: w.net, liquid: w.liquid, financial: w.financial, realEstate: w.realEstate,
      detail: [...w.byAsset.map((b) => ({ assetId: b.asset.id, value: b.value })), ...w.byLiability.map((l) => ({ liabilityId: l.liability.id, value: l.outstanding ?? NaN }))] };
    await save('snapshots', s, `Instantánea patrimonial ${ymLabel(wm)}`);
  };

  const groups = (['financiero', 'inmobiliario', 'uso_personal'] as const).map((g) => ({ g, items: (w?.byAsset ?? []).filter((b) => ASSET_GROUP[b.asset.assetClass] === g).sort((a, b) => b.value - a.value) }));
  const unvalued = model.assets().filter((a) => !w?.byAsset.some((b) => b.asset.id === a.id));

  return (
    <div className="space-y-5">
      <PageHeader title="Balance patrimonial" subtitle={wm ? `Situación a ${ymLabel(wm)} · ámbito ${model.scope === 'todo' ? 'Total' : SCOPE_LABEL[model.scope]}` : 'Sin valoraciones'}>
        <button className="btn-ghost" onClick={saveSnapshot}>Guardar instantánea</button>
        <button className="btn-ghost" onClick={() => setEditL({ id: uid(), name: '', type: 'prestamo_personal', scope: defScope, ownerIds: [], initialAmount: null, startDate: null, termMonths: null, annualRate: null, rateType: 'fijo' })}>+ Pasivo</button>
        <button className="btn-primary" onClick={() => setEditA({ id: uid(), name: '', assetClass: 'cuenta_corriente', scope: defScope, ownerIds: [], liquidity: 'inmediata', incomeGenerating: false })}>+ Activo</button>
      </PageHeader>
      {model.d.settings?.applyOwnership !== false && [...model.assets(), ...model.liabilities()].some((x) => x.ownershipShare != null && x.ownershipShare < 1) && <Notice tone="sky">Los bienes y deudas en copropiedad se computan por tu parte (p. ej. vivienda e hipoteca al 50 %). Puedes verlos al 100 % en Ajustes.</Notice>}
      {w?.liabilitiesIncomplete.length ? <Notice>Pasivos sin saldo conocido (no se suman): {w.liabilitiesIncomplete.join(', ')}. Edítalos para completar el balance.</Notice> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Activos totales" tone="asset" value={w?.assets} />
        <Kpi label="Pasivos totales" tone="liability" value={w?.liabilities} />
        <Kpi label="Patrimonio neto" tone="net" value={w && !w.missingRealAssets.length ? w.net : null} />
        <Kpi label="Patrimonio financiero neto" tone="asset" value={fin} hint="Activos financieros − deudas sin garantía inmobiliaria" />
        <Kpi label="Patrimonio líquido" tone="asset" value={w?.liquid} hint="Cuentas corrientes, remuneradas y depósitos" />
        <Kpi label="Patrimonio inmobiliario neto" tone="net" value={w && w.realEstate ? w.realEstate - w.realEstateDebt : null} hint="Valor inmuebles − hipotecas asociadas" />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Evolución histórica"><Chart option={histOpt} height={300} /></Card>
        <Card title="Distribución de activos">{w && <Chart height={300} option={donut(Object.entries(w.byClass).filter(([, v]) => v > 0).map(([k, v]) => ({ name: ASSET_CLASS_LABEL[k as AssetClass], value: v })))} />}</Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Variación del patrimonio neto" subtitle="Explicación por componentes"
          action={<select className="input !w-auto" value={from ?? ''} onChange={(e) => setCmpFrom(e.target.value)}>{model.wealthMonths.filter((m) => !wm || m < wm).reverse().map((m) => <option key={m} value={m}>desde {ymLabel(m)}</option>)}</select>}>
          {waterfall ? <Chart option={waterfall} height={280} /> : <p className="text-sm text-slate-500">Sin datos suficientes.</p>}
          {from && model.wealth(from).missingRealAssets.length ? <p className="mt-2 text-xs text-amber-700">En {ymLabel(from)} faltan valoraciones de {model.wealth(from).missingRealAssets.join(', ')}: su variación aparece completa en el periodo.</p> : null}
        </Card>
        <Card title="Distribución de pasivos">{w && w.liabilities ? <Chart height={280} option={donut(w.byLiability.filter((l) => l.outstanding).map((l) => ({ name: l.liability.name, value: l.outstanding! })))} /> : <p className="text-sm text-slate-500">Sin pasivos con saldo.</p>}</Card>
      </div>

      <Reconciliation model={model} />

      {groups.map(({ g, items }) => items.length > 0 && (
        <Card key={g} title={GROUP_LABEL[g]} subtitle={`${fmtEUR(items.reduce((s, b) => s + b.value, 0))} · ${w && w.assets ? fmtPct(items.reduce((s, b) => s + b.value, 0) / w.assets) : ''} del activo`}>
          <div className="overflow-x-auto"><table className="w-full min-w-[860px]">
            <thead><tr><th className="th">Activo</th><th className="th">Clase</th><th className="th">Ámbito</th><th className="th">Liquidez</th><th className="th text-right">Adquisición</th><th className="th text-right">Valor actual</th><th className="th text-right">Revalorización</th><th className="th">Actualizado</th><th className="th" /></tr></thead>
            <tbody>{items.map((b) => {
              const a = b.asset; const acq = a.acquisitionValue != null ? a.acquisitionValue * model.share(a) : null; const reval = acq ? b.value - acq : null;
              return (
                <tr key={a.id} className="border-t border-slate-100 dark:border-white/5">
                  <td className="td font-medium">{a.name} {a.ownershipShare != null && a.ownershipShare < 1 && <Badge tone="indigo">{Math.round(a.ownershipShare * 100)} % titularidad</Badge>} {a.incomeGenerating && <Badge tone="sky">genera renta</Badge>} {b.estimate && <Badge tone="amber">estimación</Badge>}</td>
                  <td className="td text-xs">{ASSET_CLASS_LABEL[a.assetClass]}</td>
                  <td className="td text-xs">{SCOPE_LABEL[a.scope]}</td>
                  <td className="td text-xs">{LIQ[a.liquidity]}</td>
                  <td className="td num text-right text-slate-500">{acq ? fmtEUR(acq) : '—'}{a.acquisitionDate && <span className="block text-[10px]">{a.acquisitionDate}</span>}</td>
                  <td className="td num text-right font-semibold">{fmtEUR(b.value)}</td>
                  <td className={`td num text-right ${reval == null ? 'text-slate-400' : reval >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{reval == null ? 'Sin dato' : `${fmtEUR(reval)} (${fmtPct(reval / acq!)})`}</td>
                  <td className="td text-xs">{b.date}{b.stale && <Badge tone="amber">antiguo</Badge>}</td>
                  <td className="td whitespace-nowrap text-right"><button className="btn-ghost" onClick={() => setValFor(a)}>Valorar</button><button className="btn-ghost" onClick={() => setEditA(a)}>Editar</button></td>
                </tr>);
            })}</tbody>
          </table></div>
        </Card>
      ))}
      {unvalued.length > 0 && <Card title="Activos sin valoración a esta fecha">{unvalued.map((a) => <div key={a.id} className="flex items-center justify-between py-1 text-sm"><span>{a.name} <span className="text-xs text-slate-500">{ASSET_CLASS_LABEL[a.assetClass]}</span></span><span><button className="btn-ghost" onClick={() => setValFor(a)}>Valorar</button><button className="btn-ghost" onClick={() => setEditA(a)}>Editar</button></span></div>)}</Card>}

      <Card title="Pasivos">
        <div className="overflow-x-auto"><table className="w-full min-w-[860px]">
          <thead><tr><th className="th">Pasivo</th><th className="th">Tipo</th><th className="th">Entidad</th><th className="th text-right">Importe inicial</th><th className="th text-right">Pendiente</th><th className="th text-right">Tipo interés</th><th className="th text-right">Cuota</th><th className="th">Origen dato</th><th className="th" /></tr></thead>
          <tbody>{(w?.byLiability ?? model.liabilities().map((l) => ({ liability: l, outstanding: null, source: 'sin dato' as const }))).map(({ liability: l, outstanding, source }) => (
            <tr key={l.id} className="border-t border-slate-100 dark:border-white/5">
              <td className="td font-medium">{l.name} {l.ownershipShare != null && l.ownershipShare < 1 && <Badge tone="indigo">{Math.round(l.ownershipShare * 100)} % titularidad</Badge>} {l.incomplete && <Badge tone="amber">supuestos</Badge>}</td>
              <td className="td text-xs">{LIAB_LABEL[l.type]} · {l.rateType}</td>
              <td className="td text-xs">{l.lender ?? '—'}</td>
              <td className="td num text-right">{fmtEUR(l.initialAmount == null ? null : l.initialAmount * model.share(l))}</td>
              <td className="td num text-right font-semibold">{fmtEUR(outstanding)}</td>
              <td className="td num text-right">{l.annualRate == null ? 'Sin dato' : `${l.annualRate.toLocaleString('es-ES')} %`}</td>
              <td className="td num text-right">{fmtEUR(l.monthlyPayment == null ? null : l.monthlyPayment * model.share(l), true)}</td>
              <td className="td text-xs">{source}</td>
              <td className="td text-right"><button className="btn-ghost" onClick={() => setEditL(l)}>Editar</button></td>
            </tr>))}</tbody>
        </table></div>
      </Card>

      {model.d.snapshots.length > 0 && <Card title="Instantáneas guardadas">
        <table className="w-full"><thead><tr><th className="th">Fecha</th><th className="th">Ámbito</th><th className="th text-right">Activos</th><th className="th text-right">Pasivos</th><th className="th text-right">Neto</th><th className="th text-right">Líquido</th></tr></thead>
          <tbody>{[...model.d.snapshots].sort((a, b) => b.date.localeCompare(a.date)).map((s) => <tr key={s.id} className="border-t border-slate-100 dark:border-white/5"><td className="td">{s.date}</td><td className="td text-xs">{s.note}</td><td className="td num text-right">{fmtEUR(s.assets)}</td><td className="td num text-right">{fmtEUR(s.liabilities)}</td><td className="td num text-right font-semibold">{fmtEUR(s.netWorth)}</td><td className="td num text-right">{fmtEUR(s.liquid)}</td></tr>)}</tbody></table>
      </Card>}

      <AssetModal a={editA} onClose={() => setEditA(null)} />
      <LiabilityModal l={editL} model={model} onClose={() => setEditL(null)} />
      <ValuationModal a={valFor} model={model} onClose={() => setValFor(null)} />
    </div>
  );
}

function AssetModal({ a, onClose }: { a: Asset | null; onClose: () => void }) {
  const [s, setS] = useState<Asset | null>(a);
  if (a && s?.id !== a.id) setS(a);
  if (!a || !s) return null;
  const set = (p: Partial<Asset>) => setS({ ...s, ...p });
  return (
    <Modal open title={s.name ? `Activo: ${s.name}` : 'Nuevo activo'} onClose={onClose}>
      <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => { e.preventDefault(); await save('assets', s, `Activo ${s.name}`); onClose(); }}>
        <Field label="Nombre" className="col-span-2"><input className="input" value={s.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
        <Field label="Clase"><select className="input" value={s.assetClass} onChange={(e) => set({ assetClass: e.target.value as AssetClass })}>{Object.entries(ASSET_CLASS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Ámbito / titularidad"><select className="input" value={s.scope} onChange={(e) => set({ scope: e.target.value as Scope })}><option value="comun">Común</option><option value="jc">{SCOPE_LABEL.jc}</option></select></Field>
        <Field label="Entidad depositaria"><input className="input" value={s.institution ?? ''} onChange={(e) => set({ institution: e.target.value })} /></Field>
        <Field label="Grado de liquidez"><select className="input" value={s.liquidity} onChange={(e) => set({ liquidity: e.target.value as Liquidity })}>{Object.entries(LIQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Fecha de adquisición"><input className="input" type="date" value={s.acquisitionDate ?? ''} onChange={(e) => set({ acquisitionDate: e.target.value || undefined })} /></Field>
        <Field label="Valor de adquisición (€)"><input className="input" type="number" step="0.01" value={s.acquisitionValue ?? ''} onChange={(e) => set({ acquisitionValue: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
        <Field label="Tu titularidad (%)"><input className="input" type="number" min={0} max={100} value={s.ownershipShare == null ? 100 : Math.round(s.ownershipShare * 100)} onChange={(e) => set({ ownershipShare: Number(e.target.value) >= 100 ? undefined : Number(e.target.value) / 100 })} /></Field>
        <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={s.incomeGenerating} onChange={(e) => set({ incomeGenerating: e.target.checked })} /> Genera ingresos (dividendos, intereses, rentas)</label>
        <Field label="Notas / fuente de la estimación" className="col-span-2"><textarea className="input" rows={2} value={s.estimateSource ?? s.notes ?? ''} onChange={(e) => set({ estimateSource: e.target.value })} /></Field>
        <div className="col-span-2 flex justify-between pt-2">
          <button type="button" className="btn-danger" onClick={async () => { if (confirm('¿Archivar este activo? Su historial se conserva.')) { await save('assets', { ...s, archived: true }, 'Archivado'); onClose(); } }}>Archivar</button>
          <button className="btn-primary">Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function ValuationModal({ a, model, onClose }: { a: Asset | null; model: Model; onClose: () => void }) {
  const [date, setDate] = useState(todayISO());
  const [value, setValue] = useState('');
  const [estimate, setEstimate] = useState(false);
  if (!a) return null;
  const hist = model.d.valuations.filter((v) => v.assetId === a.id).sort((x, y) => y.date.localeCompare(x.date));
  return (
    <Modal open title={`Valoraciones: ${a.name}`} onClose={onClose}>
      <form className="mb-4 grid grid-cols-3 items-end gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const v: Valuation = { id: uid(), assetId: a.id, date, value: Number(value), estimate, source: 'manual' };
        await save('valuations', v, `Valoración ${a.name} ${date}: ${value} €`); setValue('');
      }}>
        <Field label="Fecha"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        <Field label="Valor (€)"><input className="input" type="number" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} required /></Field>
        <button className="btn-primary">Añadir</button>
        <label className="col-span-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={estimate} onChange={(e) => setEstimate(e.target.checked)} /> Es una estimación (no valor de mercado observado)</label>
      </form>
      <div className="max-h-72 overflow-auto">
        {hist.map((v) => <div key={v.id} className="flex items-center justify-between border-t border-slate-100 py-1 text-sm dark:border-white/5"><span className="num">{v.date} {v.estimate && <Badge tone="amber">est.</Badge>} <span className="text-xs text-slate-400">{v.note}</span></span><span className="flex items-center gap-2"><b className="num">{fmtEUR(v.value, true)}</b><button className="btn-ghost text-xs" onClick={() => remove('valuations', v.id, `Valoración ${a.name} ${v.date} eliminada`)}>✕</button></span></div>)}
      </div>
    </Modal>
  );
}

export function LiabilityModal({ l, model, onClose }: { l: Liability | null; model: Model; onClose: () => void }) {
  const [s, setS] = useState<Liability | null>(l);
  const [obs, setObs] = useState({ date: todayISO(), outstanding: '' });
  if (l && s?.id !== l.id) setS(l);
  if (!l || !s) return null;
  const set = (p: Partial<Liability>) => setS({ ...s, ...p });
  const num = (v: string) => (v === '' ? null : Number(v));
  const balances = model.d.liabilityBalances.filter((b) => b.liabilityId === s.id).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Modal open wide title={s.name ? `Pasivo: ${s.name}` : 'Nuevo pasivo'} onClose={onClose}>
      <form className="grid grid-cols-2 gap-3 sm:grid-cols-3" onSubmit={async (e) => { e.preventDefault(); await save('liabilities', s, `Pasivo ${s.name}`); onClose(); }}>
        <Field label="Nombre" className="col-span-2 sm:col-span-3"><input className="input" value={s.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
        <Field label="Tipo"><select className="input" value={s.type} onChange={(e) => set({ type: e.target.value as LiabilityType })}>{Object.entries(LIAB_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Ámbito"><select className="input" value={s.scope} onChange={(e) => set({ scope: e.target.value as Scope })}><option value="comun">Común</option><option value="jc">{SCOPE_LABEL.jc}</option></select></Field>
        <Field label="Entidad acreedora"><input className="input" value={s.lender ?? ''} onChange={(e) => set({ lender: e.target.value })} /></Field>
        <Field label="Importe inicial (€)"><input className="input" type="number" step="0.01" value={s.initialAmount ?? ''} onChange={(e) => set({ initialAmount: num(e.target.value) })} /></Field>
        <Field label="Fecha de firma"><input className="input" type="date" value={s.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || null })} /></Field>
        <Field label="Plazo (meses)"><input className="input" type="number" value={s.termMonths ?? ''} onChange={(e) => set({ termMonths: num(e.target.value) })} /></Field>
        <Field label="Tipo de interés anual (%)"><input className="input" type="number" step="0.001" value={s.annualRate ?? ''} onChange={(e) => set({ annualRate: num(e.target.value) })} /></Field>
        <Field label="Modalidad"><select className="input" value={s.rateType} onChange={(e) => set({ rateType: e.target.value as Liability['rateType'] })}><option value="fijo">Fijo</option><option value="variable">Variable</option><option value="mixto">Mixto</option></select></Field>
        <Field label="Cuota mensual (€)"><input className="input" type="number" step="0.01" value={s.monthlyPayment ?? ''} onChange={(e) => set({ monthlyPayment: num(e.target.value) })} /></Field>
        <Field label="Garantía (activo)" className="col-span-2"><select className="input" value={s.securedAssetId ?? ''} onChange={(e) => set({ securedAssetId: e.target.value || undefined })}><option value="">—</option>{model.d.assets.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Field label="Tu titularidad (%)"><input className="input" type="number" min={0} max={100} value={s.ownershipShare == null ? 100 : Math.round(s.ownershipShare * 100)} onChange={(e) => set({ ownershipShare: Number(e.target.value) >= 100 ? undefined : Number(e.target.value) / 100 })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.incomplete} onChange={(e) => set({ incomplete: e.target.checked })} /> Datos con supuestos</label>
        <Field label="Supuestos / notas" className="col-span-2 sm:col-span-3"><textarea className="input" rows={2} value={s.assumptions ?? ''} onChange={(e) => set({ assumptions: e.target.value })} /></Field>
        <div className="col-span-2 flex justify-between pt-2 sm:col-span-3">
          <button type="button" className="btn-danger" onClick={async () => { if (confirm('¿Archivar este pasivo?')) { await save('liabilities', { ...s, archived: true }, 'Archivado'); onClose(); } }}>Archivar</button>
          <button className="btn-primary">Guardar</button>
        </div>
      </form>
      <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/10">
        <p className="mb-2 text-sm font-semibold">Saldos pendientes observados <span className="font-normal text-slate-500">(extracto del banco; corrigen el cuadro teórico)</span></p>
        <form className="mb-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); await save('liabilityBalances', { id: uid(), liabilityId: s.id, date: obs.date, outstanding: Number(obs.outstanding) }, `Saldo ${s.name} ${obs.date}`); setObs({ ...obs, outstanding: '' }); }}>
          <Field label="Fecha"><input className="input" type="date" value={obs.date} onChange={(e) => setObs({ ...obs, date: e.target.value })} /></Field>
          <Field label="Capital pendiente (€)"><input className="input" type="number" step="0.01" value={obs.outstanding} onChange={(e) => setObs({ ...obs, outstanding: e.target.value })} required /></Field>
          <button className="btn-ghost">Añadir saldo</button>
        </form>
        {balances.map((b) => <div key={b.id} className="flex justify-between py-1 text-sm"><span className="num">{b.date}</span><span><b className="num">{fmtEUR(b.outstanding, true)}</b><button className="btn-ghost text-xs" onClick={() => remove('liabilityBalances', b.id)}>✕</button></span></div>)}
      </div>
    </Modal>
  );
}

/** Conciliación: ¿cuánto del ahorro registrado aparece en el patrimonio financiero? */
function Reconciliation({ model }: { model: Model }) {
  const ms = model.wealthMonths;
  if (ms.length < 2) return null;
  const years = [...new Set(ms.map((m) => Number(m.slice(0, 4))))];
  const rows = years.map((y) => {
    const start = ms.filter((m) => m < `${y}-01`).at(-1) ?? ms.find((m) => m.startsWith(String(y)))!;
    const end = ms.filter((m) => m.startsWith(String(y))).at(-1)!;
    const flowMonths = model.months.filter((m) => m > start && m <= end);
    const f = model.sumFlows(flowMonths);
    const d = model.wealth(end).financial - model.wealth(start).financial;
    const cf = f ? cashflow(f) : null;
    return { y, start, end, d, cf, gap: cf == null ? null : d - cf };
  }).filter((r) => r.start !== r.end);
  return (
    <Card title="Conciliación: ahorro registrado frente a patrimonio financiero" subtitle="Si los flujos estuvieran completos, la diferencia sería solo la rentabilidad de mercado de las inversiones">
      <div className="overflow-x-auto"><table className="w-full min-w-[720px]">
        <thead><tr><th className="th">Periodo</th><th className="th text-right">Variación patrimonio financiero</th><th className="th text-right">Excedente de caja registrado</th><th className="th text-right">Diferencia</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.y} className="border-t border-slate-100 dark:border-white/5">
            <td className="td">{ymLabel(r.start, true)} → {ymLabel(r.end, true)}</td>
            <td className="td num text-right">{fmtEUR(r.d)}</td>
            <td className="td num text-right">{fmtEUR(r.cf)}</td>
            <td className={`td num text-right font-semibold ${r.gap == null ? '' : r.gap < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{fmtEUR(r.gap)}</td>
          </tr>))}</tbody>
      </table></div>
      <p className="mt-2 text-xs text-slate-500">Excedente de caja = ingresos − gastos − amortización de deuda − compras de activos (más asignaciones internas en vistas parciales). Una diferencia negativa indica dinero que salió del circuito registrado: gastos no anotados, efectivo, cuentas no incluidas (p. ej. aportaciones a inversiones de la pareja) o pagos con tarjeta duplicados; una positiva, plusvalías de mercado o ingresos no anotados.</p>
    </Card>
  );
}

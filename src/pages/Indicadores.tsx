import { useStore } from '../store';
import { Badge, Card, PageHeader, fmt } from '../components/ui';
import { indicators, DEFAULT_THRESHOLDS } from '../engine/metrics';
import { db } from '../db';
import { ymLabel } from '../lib/format';
import type { Thresholds } from '../types';

const TH_FIELDS: [keyof Thresholds, string, string][] = [
  ['savingsRateMin', 'Tasa de ahorro mínima', '%'], ['debtToAssetsMax', 'Endeudamiento máximo', '%'], ['debtServiceMax', 'Servicio de deuda máximo', '%'],
  ['autonomyMonthsMin', 'Autonomía mínima', 'meses'], ['fixedCostsMax', 'Gastos fijos máximos', '%'], ['ltvMax', 'LTV máximo', '%'],
];

export default function Indicadores() {
  const { model, month, settings } = useStore();
  if (!model || !month) return null;
  const ind = indicators(model, month, settings);
  const th = settings?.thresholds ?? DEFAULT_THRESHOLDS;
  const setTh = (k: keyof Thresholds, v: number) => db.settings.update('settings', { thresholds: { ...th, [k]: v } });
  return (
    <div className="space-y-5">
      <PageHeader title="Indicadores de salud financiera" subtitle={`Ventana de 12 meses hasta ${ymLabel(month)}. Sin puntuaciones agregadas: cada indicador se compara con tu umbral.`} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ind.map((i) => {
          const ok = i.value == null || !i.threshold ? null : i.threshold.better === 'higher' ? i.value >= i.threshold.value : i.value <= i.threshold.value;
          return (
            <Card key={i.key}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold">{i.name}</p>
                {ok == null ? (i.value == null ? <Badge>Sin dato</Badge> : null) : ok ? <Badge tone="emerald">Dentro del umbral</Badge> : <Badge tone="rose">Fuera del umbral</Badge>}
              </div>
              <p className={`num mt-2 text-3xl font-semibold ${i.value == null ? 'text-slate-400' : ''}`}>{fmt(i.value, i.format === 'months' ? 'months' : i.format)}</p>
              {i.threshold && <p className="mt-1 text-xs text-slate-500">Umbral: {i.threshold.better === 'higher' ? '≥' : '≤'} {fmt(i.threshold.value, i.format === 'months' ? 'months' : i.format)}</p>}
              <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">{i.meaning}</p>
              <p className="mt-1 font-mono text-[11px] text-slate-500">{i.formula}</p>
              {i.note && <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{i.note}</p>}
            </Card>
          );
        })}
      </div>
      <Card title="Umbrales de referencia" subtitle="Configurables; se guardan en este navegador">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {TH_FIELDS.map(([k, l, u]) => (
            <label key={k} className="block"><span className="label">{l} ({u})</span><input className="input num" type="number" defaultValue={th[k]} onBlur={(e) => setTh(k, Number(e.target.value))} /></label>
          ))}
        </div>
      </Card>
    </div>
  );
}

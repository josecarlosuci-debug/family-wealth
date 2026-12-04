import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useDark } from '../store';

export type EOption = echarts.EChartsOption;

export function Chart({ option, height = 300, onClick }: { option: EOption; height?: number; onClick?: (p: unknown) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const dark = useDark();
  useEffect(() => {
    if (!ref.current) return;
    inst.current = echarts.init(ref.current, dark ? 'dark' : undefined, { renderer: 'canvas' });
    const ro = new ResizeObserver(() => inst.current?.resize());
    ro.observe(ref.current);
    return () => { ro.disconnect(); inst.current?.dispose(); inst.current = null; };
  }, [dark]);
  useEffect(() => {
    const base: EOption = {
      backgroundColor: 'transparent',
      textStyle: { fontFamily: 'Inter, system-ui, sans-serif' },
      grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', confine: true, valueFormatter: (v) => eurTip(v as number) },
    };
    inst.current?.setOption({ ...base, ...option }, true);
  }, [option, dark]);
  useEffect(() => {
    if (!onClick || !inst.current) return;
    inst.current.on('click', onClick);
    return () => { inst.current?.off('click'); };
  }, [onClick, dark]);
  return <div ref={ref} style={{ height, width: '100%' }} />;
}

const nf = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const eurTip = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? 'Sin dato' : nf.format(v));
export const eurAxis = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('es-ES', { maximumFractionDigits: 0 })} k€` : `${v} €`);
export const COLORS = { income: '#0f9d76', expense: '#e5484d', asset: '#2f7fd6', liability: '#d97706', net: '#5b5bd6', muted: '#94a3b8', savings: '#0ea5e9' };

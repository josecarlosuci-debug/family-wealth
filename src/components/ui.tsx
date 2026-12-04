import type { ReactNode } from 'react';
import { fmtEUR, fmtNum, fmtPct, NA } from '../lib/format';

export function Card({ title, subtitle, action, children, className = '' }: { title?: ReactNode; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 sm:p-5 ${className}`}>
      {(title || action) && (
        <header className="mb-3 flex items-start justify-between gap-3">
          <div>
            {title && <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Delta({ cur, prev, label, invert = false, pct = true, pp = false }: { cur: number | null | undefined; prev: number | null | undefined; label: string; invert?: boolean; pct?: boolean; pp?: boolean }) {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev)) return <span className="text-slate-400">{label}: {NA.toLowerCase()}</span>;
  const diff = cur - prev;
  const rel = prev !== 0 ? diff / Math.abs(prev) : null;
  const good = invert ? diff < 0 : diff > 0;
  const color = diff === 0 ? 'text-slate-500' : good ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  return (
    <span className={color}>
      {diff > 0 ? '▲' : diff < 0 ? '▼' : '•'} {pp ? `${(Math.abs(diff) * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} p.p.` : pct && rel != null ? fmtPct(Math.abs(rel)) : fmtEUR(Math.abs(diff))}
      <span className="ml-1 text-slate-400">{label}</span>
    </span>
  );
}

export type Fmt = 'eur' | 'pct' | 'months' | 'ratio' | 'num';
export const fmt = (v: number | null | undefined, f: Fmt) =>
  f === 'eur' ? fmtEUR(v) : f === 'pct' ? fmtPct(v) : f === 'months' ? (v == null ? NA : `${fmtNum(v)} meses`) : f === 'ratio' ? (v == null ? NA : `${fmtNum(v)}×`) : fmtNum(v);

export function Kpi({ label, value, format = 'eur', tone = 'ink', prevMonth, prevYear, invert, hint, badge, text }: {
  label: string; value: number | null | undefined; format?: Fmt; tone?: 'income' | 'expense' | 'asset' | 'liability' | 'net' | 'ink';
  prevMonth?: number | null; prevYear?: number | null; invert?: boolean; hint?: string; badge?: ReactNode; text?: string;
}) {
  const toneCls = { income: 'bg-emerald-500', expense: 'bg-rose-500', asset: 'bg-sky-500', liability: 'bg-amber-500', net: 'bg-indigo-500', ink: 'bg-slate-400' }[tone];
  const isPct = format === 'pct';
  return (
    <div className="card relative overflow-hidden p-4" title={hint}>
      <span className={`absolute inset-y-0 left-0 w-1 ${toneCls}`} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
        {badge}
      </div>
      <p className={`num mt-1 text-xl font-semibold tracking-tight sm:text-2xl ${value == null && !text ? 'text-slate-400' : ''}`}>{text ?? fmt(value, format)}</p>
      {(prevMonth !== undefined || prevYear !== undefined) && (
        <div className="mt-1.5 flex flex-col gap-0.5 text-[11px]">
          {prevMonth !== undefined && <Delta cur={value} prev={prevMonth} label="vs mes ant." invert={invert} pp={isPct} />}
          {prevYear !== undefined && <Delta cur={value} prev={prevYear} label="vs año ant." invert={invert} pp={isPct} />}
        </div>
      )}
    </div>
  );
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'amber' | 'emerald' | 'rose' | 'indigo' | 'sky' }) {
  const t = {
    slate: 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
    emerald: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
    rose: 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300',
    indigo: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300',
    sky: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  }[tone];
  return <span className={`chip ${t}`}>{children}</span>;
}

export function Notice({ children, tone = 'amber' }: { children: ReactNode; tone?: 'amber' | 'sky' | 'rose' }) {
  const t = { amber: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200', sky: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200', rose: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200' }[tone];
  return <div className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${t}`}>{children}</div>;
}

export function Progress({ value, tone }: { value: number | null; tone?: string }) {
  const v = value == null ? 0 : Math.max(0, Math.min(value, 1.5));
  const color = tone ?? (value == null ? 'bg-slate-300' : value > 1 ? 'bg-rose-500' : value > 0.85 ? 'bg-amber-500' : 'bg-emerald-500');
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(v, 1) * 100}%` }} />
    </div>
  );
}

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-2 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div className={`card max-h-[92vh] w-full overflow-auto p-5 ${wide ? 'max-w-3xl' : 'max-w-lg'}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold">{title}</h3>
          <button className="btn-ghost" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="label">{label}</span>{children}</label>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-white/15">{children}</div>;
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-white/10">
      {options.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${value === k ? 'bg-white text-slate-900 shadow-sm dark:bg-white/20 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'}`}>{l}</button>
      ))}
    </div>
  );
}

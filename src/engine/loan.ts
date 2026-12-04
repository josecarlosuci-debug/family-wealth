// Cálculos de préstamos: sistema francés (cuota constante).
import type { Liability } from '../types';
import { ymAdd, ym, type YM } from '../lib/format';

export interface ScheduleRow {
  n: number;
  month: YM;
  payment: number;
  interest: number;
  principal: number;
  extra: number;
  balance: number;
}

export function frenchPayment(principal: number, annualRatePct: number, months: number): number {
  const i = annualRatePct / 100 / 12;
  if (months <= 0) return principal;
  if (i === 0) return principal / months;
  return (principal * i) / (1 - Math.pow(1 + i, -months));
}

/** Meses necesarios para amortizar `principal` con `payment` constante. */
export function monthsToRepay(principal: number, annualRatePct: number, payment: number): number {
  const i = annualRatePct / 100 / 12;
  if (i === 0) return Math.ceil(principal / payment);
  const x = 1 - (principal * i) / payment;
  if (x <= 0) return Infinity;
  return Math.ceil(-Math.log(x) / Math.log(1 + i));
}

export interface ScheduleOptions {
  principal: number;
  annualRate: number;
  months: number;
  startMonth: YM;          // mes de la primera cuota
  payment?: number | null; // cuota contractual, si se conoce
  extra?: { month: YM; amount: number; mode: 'cuota' | 'plazo' }[];
  rateChanges?: { month: YM; annualRate: number }[];
}

export function buildSchedule(o: ScheduleOptions): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  let balance = o.principal;
  let rate = o.annualRate;
  let remaining = o.months;
  let payment = o.payment ?? frenchPayment(balance, rate, remaining);
  let month = o.startMonth;
  let n = 0;
  const extras = [...(o.extra ?? [])].sort((a, b) => a.month.localeCompare(b.month));
  const changes = [...(o.rateChanges ?? [])].sort((a, b) => a.month.localeCompare(b.month));
  while (balance > 0.005 && n < 1200) {
    n++;
    const ch = changes.find((c) => c.month === month);
    if (ch) {
      rate = ch.annualRate;
      payment = frenchPayment(balance, rate, remaining); // revisión: se recalcula la cuota con el plazo restante
    }
    const interest = balance * (rate / 100 / 12);
    let principal = Math.min(payment - interest, balance);
    if (principal < 0) principal = 0;
    balance -= principal;
    remaining--;
    let extra = 0;
    for (const e of extras.filter((x) => x.month === month)) {
      const a = Math.min(e.amount, balance);
      balance -= a;
      extra += a;
      if (balance > 0.005) {
        if (e.mode === 'cuota') payment = frenchPayment(balance, rate, remaining);
        else remaining = monthsToRepay(balance, rate, payment);
      }
    }
    rows.push({ n, month, payment: principal + interest, interest, principal, extra, balance: Math.max(balance, 0) });
    month = ymAdd(month, 1);
  }
  return rows;
}

/** Cuadro teórico de un pasivo registrado, o null si faltan condiciones. */
export function liabilitySchedule(l: Liability): ScheduleRow[] | null {
  if (l.initialAmount == null || l.annualRate == null || l.termMonths == null || !l.startDate) return null;
  return buildSchedule({
    principal: l.initialAmount,
    annualRate: l.annualRate,
    months: l.termMonths,
    startMonth: ymAdd(ym(l.startDate), 1),
    payment: l.monthlyPayment ?? null,
  });
}

export function summarize(rows: ScheduleRow[]) {
  const totalInterest = rows.reduce((s, r) => s + r.interest, 0);
  const totalPaid = rows.reduce((s, r) => s + r.payment + r.extra, 0);
  return { totalInterest, totalPaid, months: rows.length, endMonth: rows.at(-1)?.month ?? null };
}

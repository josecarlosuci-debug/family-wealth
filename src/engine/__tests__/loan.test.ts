import { describe, expect, test } from 'vitest';
import { buildSchedule, frenchPayment, monthsToRepay, summarize } from '../loan';

describe('préstamos (sistema francés)', () => {
  test('cuota de referencia', () => {
    expect(frenchPayment(100000, 3, 240)).toBeCloseTo(554.6, 1);
    expect(frenchPayment(1200, 0, 12)).toBe(100);
  });
  test('el cuadro amortiza todo el capital', () => {
    const rows = buildSchedule({ principal: 100000, annualRate: 3, months: 240, startMonth: '2025-01' });
    expect(rows).toHaveLength(240);
    expect(rows.at(-1)!.balance).toBeLessThan(0.01);
    const s = summarize(rows);
    expect(rows.reduce((a, r) => a + r.principal, 0)).toBeCloseTo(100000, 2);
    expect(s.totalInterest).toBeCloseTo(554.6 * 240 - 100000, -1);
  });
  test('amortización anticipada: plazo ahorra más intereses que cuota', () => {
    const base = summarize(buildSchedule({ principal: 200000, annualRate: 2.5, months: 300, startMonth: '2025-01' }));
    const plazo = summarize(buildSchedule({ principal: 200000, annualRate: 2.5, months: 300, startMonth: '2025-01', extra: [{ month: '2026-01', amount: 20000, mode: 'plazo' }] }));
    const cuota = summarize(buildSchedule({ principal: 200000, annualRate: 2.5, months: 300, startMonth: '2025-01', extra: [{ month: '2026-01', amount: 20000, mode: 'cuota' }] }));
    expect(plazo.totalInterest).toBeLessThan(cuota.totalInterest);
    expect(cuota.totalInterest).toBeLessThan(base.totalInterest);
    expect(plazo.months).toBeLessThan(300);
    expect(cuota.months).toBe(300);
  });
  test('meses para amortizar', () => {
    expect(monthsToRepay(100000, 3, frenchPayment(100000, 3, 240))).toBe(240);
  });
});

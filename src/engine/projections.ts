// Simulador de proyecciones patrimoniales (estimaciones, no datos reales).
export interface ProjectionInputs {
  years: number;
  income: number;            // ingresos netos anuales iniciales
  expenses: number;          // gastos anuales iniciales (consumo + intereses)
  financial: number;         // patrimonio financiero inicial (incluye liquidez)
  liquid: number;            // de él, liquidez
  realEstate: number;
  vehicles: number;
  debt: number;              // deuda viva
  debtPaymentAnnual: number; // cuotas anuales (principal + intereses)
  debtRate: number;          // % anual
  passiveIncome: number;     // rentas pasivas anuales iniciales
  extraContribution: number; // aportación periódica anual adicional
  // Hipótesis (% anual)
  salaryGrowth: number;
  inflation: number;
  expenseGrowth: number;
  investReturn: number;
  savingsRateOverride: number | null; // si se fija, sustituye al ahorro calculado
  dividendGrowth: number;
  vehicleDepreciation: number;
  realEstateGrowth: number;
  extraDebtRepayment: number;  // amortización anticipada anual
  liquidTargetMonths: number;  // meses de gasto que se mantienen en liquidez
}

export interface ProjectionYear {
  year: number;
  income: number; expenses: number; savings: number;
  financial: number; liquid: number; realEstate: number; vehicles: number; debt: number;
  netWorth: number; passive: number; deflator: number;
}

export function project(p: ProjectionInputs): ProjectionYear[] {
  const out: ProjectionYear[] = [];
  let { income, expenses, financial, realEstate, vehicles, debt, passiveIncome } = p;
  let deflator = 1;
  const r = p.investReturn / 100;
  for (let y = 0; y <= p.years; y++) {
    if (y > 0) {
      income *= 1 + p.salaryGrowth / 100;
      expenses *= 1 + p.expenseGrowth / 100;
      passiveIncome *= 1 + p.dividendGrowth / 100;
      // Deuda: interés y cuotas (el principal reduce deuda; el interés ya está en gastos al inicio, se recalcula)
      const interest = debt * (p.debtRate / 100);
      const payment = Math.min(p.debtPaymentAnnual, debt + interest);
      const principal = Math.max(payment - interest, 0);
      const extra = Math.min(p.extraDebtRepayment, Math.max(debt - principal, 0));
      debt = Math.max(debt - principal - extra, 0);
      const opSavings = p.savingsRateOverride != null ? income * (p.savingsRateOverride / 100) : income - expenses - interest;
      const toInvest = opSavings - principal - extra + p.extraContribution;
      financial = financial * (1 + r) + toInvest * (1 + r / 2);
      realEstate *= 1 + p.realEstateGrowth / 100;
      vehicles *= 1 - p.vehicleDepreciation / 100;
      deflator *= 1 + p.inflation / 100;
    }
    const savings = p.savingsRateOverride != null ? income * (p.savingsRateOverride / 100) : income - expenses;
    const liquid = Math.min(financial, (expenses / 12) * p.liquidTargetMonths);
    out.push({
      year: y, income, expenses, savings, financial, liquid, realEstate, vehicles, debt,
      netWorth: financial + realEstate + vehicles - debt, passive: passiveIncome, deflator,
    });
  }
  return out;
}

export type ScenarioKey = 'conservador' | 'base' | 'optimista';
export const SCENARIO_LABEL: Record<ScenarioKey, string> = { conservador: 'Conservador', base: 'Base', optimista: 'Optimista' };

export const SCENARIOS: Record<ScenarioKey, Partial<ProjectionInputs>> = {
  conservador: { salaryGrowth: 1.5, inflation: 3, expenseGrowth: 3, investReturn: 3, dividendGrowth: 2, vehicleDepreciation: 15, realEstateGrowth: 1 },
  base: { salaryGrowth: 2.5, inflation: 2.5, expenseGrowth: 2.5, investReturn: 5.5, dividendGrowth: 4, vehicleDepreciation: 12, realEstateGrowth: 2.5 },
  optimista: { salaryGrowth: 3.5, inflation: 2, expenseGrowth: 2, investReturn: 7.5, dividendGrowth: 6, vehicleDepreciation: 10, realEstateGrowth: 4 },
};

import { afterEach, expect, test } from 'vitest';
import { classify, GENERIC_PROFILE, setProfile, type ClassifierProfile } from '../classify';

afterEach(() => setProfile(null));

test('perfil genérico: deudas, viajes y gastos', () => {
  expect(classify('FR', 'fijo', 'Hipoteca').kind).toBe('cuota_deuda');
  expect(classify('FR', 'fijo', 'Devolución préstamo familiar').liabilityKey).toBe('prestamo_familiar');
  expect(classify('FR', 'fijo', 'Vuelos vacaciones').catKey).toBe('viajes');
  expect(classify('FR', 'variable', 'Gastos coches (diésel 40€').catKey).toBe('transporte');
  expect(classify('FR', 'fijo', 'Colegio ').catKey).toBe('educacion');
  expect(classify('JC', 'ingreso', 'Resto nómina').kind).toBe('transferencia');
  expect(classify('JC', 'ingreso', 'Dividendos').catKey).toBe('dividendos');
});

test('un perfil propio añade reglas sin tocar el código', () => {
  const p: ClassifierProfile = {
    ...GENERIC_PROFILE,
    incomeJC: [['^clinica', { kind: 'transferencia', fromCommon: true }], ...GENERIC_PROFILE.incomeJC],
    expense: [['coche nuevo', { kind: 'compra_activo', assetKey: 'FR|coche nuevo' }], ...GENERIC_PROFILE.expense],
  };
  setProfile(p);
  expect(classify('JC', 'ingreso', 'Clínica 30 %').kind).toBe('transferencia');
  expect(classify('FR', 'fijo', 'Coche nuevo (segunda mano)').kind).toBe('compra_activo');
  setProfile(null);
  expect(classify('FR', 'fijo', 'Coche nuevo (segunda mano)').kind).toBe('gasto');
});

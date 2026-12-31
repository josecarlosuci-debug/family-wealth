import 'fake-indexeddb/auto';
import { beforeEach, expect, test } from 'vitest';
import { db } from '../../db';
import { importExpenses } from '../sync';
import { normLabel } from '../classify';
import type { ParsedExpenses, RawTx } from '../importers';

// Datos totalmente inventados: ni conceptos, ni importes, ni celdas proceden de una hoja real.
const SHEET = 'Hoja Ficticia';
const row = (label: string, amount: number, cell: string, n = 1): RawTx => ({
  originKey: `comun|2031-05|variable|${normLabel(label)}|${n}`, scope: 'comun', month: '2031-05', section: 'variable', label, amount, cell, sheet: SHEET,
});
const parsed = (rows: RawTx[]): ParsedExpenses => ({ kind: 'gastos', year: 2031, rows, warnings: [], excelTotals: {} });
const all = () => db.transactions.toArray();

beforeEach(async () => { await db.delete(); await db.open(); });

test('si cambia el texto de un concepto, se actualiza en lugar de duplicarse', async () => {
  await importExpenses(parsed([row('Acuario (peces 11€', 11, 'ZA901'), row('Telescopio', 222, 'ZB902')]), 'a.xlsx');
  const next = () => parsed([row('Acuario (peces 11€, algas 22€', 33, 'ZA901'), row('Telescopio', 222, 'ZB902')]);
  const rep = await importExpenses(next(), 'b.xlsx');
  const tx = await all();
  expect(tx).toHaveLength(2);
  expect(tx.find((t) => t.origin === `${SHEET} ZA901`)!.amount).toBe(33);
  expect(rep).toMatchObject({ created: 0, updated: 1, duplicates: 1 });
  // Reimportar igual no cambia nada
  expect(await importExpenses(next(), 'b.xlsx')).toMatchObject({ created: 0, updated: 0, duplicates: 2 });
});

test('no pisa lo corregido a mano', async () => {
  await importExpenses(parsed([row('Globos (rojos 44€', 44, 'ZC903')]), 'a.xlsx');
  const t = (await all())[0];
  await db.transactions.update(t.id, { amount: 55, edited: true });
  const rep = await importExpenses(parsed([row('Globos (rojos 44€, verdes 33€', 77, 'ZC903')]), 'b.xlsx');
  const tx = await all();
  expect(tx).toHaveLength(1);
  expect(tx[0].amount).toBe(55);
  expect(rep.skipped).toBe(1);
});

test('si en la celda hay otro concepto (filas desplazadas), crea uno nuevo y no sobrescribe', async () => {
  await importExpenses(parsed([row('Cometas', 88, 'ZD904')]), 'a.xlsx');
  await importExpenses(parsed([row('Marionetas', 99, 'ZD904'), row('Cometas', 88, 'ZD905')]), 'b.xlsx');
  expect((await all()).map((t) => t.amount).sort()).toEqual([88, 99]);
});

import 'fake-indexeddb/auto';
import { beforeEach, expect, test } from 'vitest';
import * as XLSX from '@e965/xlsx';
import { db } from '../../db';
import { importFiles } from '../sync';

// Datos totalmente inventados: ni conceptos, ni importes proceden de una hoja real.
const ITEMS: [string, number][] = [['Acuario', 11], ['Telescopio', 222], ['Globos', 44], ['Cometas', 88], ['Marionetas', 99], ['Canicas', 7]];
type Block = { date: string; items?: [string, number][] };
/** Libro con la estructura de la hoja de gastos: fecha en la columna A y gastos variables en F:G. */
const book = (blocks: Block[]): ArrayBuffer => {
  const g: unknown[][] = [[null], [null]];
  for (const b of blocks) {
    const [y, m] = b.date.split('-').map(Number);
    g.push([new Date(y, m - 1, 1, 12)], [null]);
    for (const [l, v] of b.items ?? ITEMS) g.push([null, null, null, null, null, l, v]);
    g.push(['TOTAL'], [null]);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(g, { cellDates: true }), 'Control Familia Ficticia');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true });
};
const imp = async (name: string, blocks: Block[]) => (await importFiles([{ name, data: book(blocks) }]))[0];
const months = async () => [...new Set((await db.transactions.toArray()).map((t) => t.date.slice(0, 7)))].sort();
const NEW: [string, number][] = [['Acuario', 12], ['Telescopio', 230], ['Trompetas', 5]];

beforeEach(async () => {
  await db.delete(); await db.open();
  await imp('Ficticio 2030.xlsx', [{ date: '2030-01' }, { date: '2030-02' }]);
});

test('copia del año anterior: solo se leen los meses con la fecha nueva', async () => {
  const before = (await db.transactions.toArray()).length;
  const rep = await imp('Ficticio 2031.xlsx', [{ date: '2031-01', items: NEW }, { date: '2030-02', items: [['Acuario', 999]] }]);
  expect(rep).toMatchObject({ created: 3, updated: 0, duplicates: 0 });
  expect(rep.warnings.join()).toContain('Meses ignorados por no ser de 2031: 2030-02');
  expect((await db.transactions.toArray()).length).toBe(before + 3);
  expect((await db.transactions.toArray()).some((t) => t.amount === 999)).toBe(false);
});

test('fecha cambiada pero importes sin actualizar: el mes se omite hasta que se rellena', async () => {
  const rep = await imp('Ficticio 2031.xlsx', [{ date: '2031-01', items: NEW }, { date: '2031-02' }]);
  expect(rep.created).toBe(3);
  expect(rep.warnings.join()).toContain('2031-02 omitido');
  expect(await months()).toEqual(['2030-01', '2030-02', '2031-01']);
  const next = await imp('Ficticio 2031.xlsx', [{ date: '2031-01', items: NEW }, { date: '2031-02', items: NEW }]);
  expect(next).toMatchObject({ created: 3, duplicates: 3 });
});

test('fichero con nombre del año nuevo y todas las fechas antiguas: no importa nada', async () => {
  const before = await db.transactions.toArray();
  const rep = await imp('Ficticio 2031.xlsx', [{ date: '2030-01', items: NEW }]);
  expect(rep).toMatchObject({ created: 0, updated: 0 });
  expect(rep.warnings.join()).toContain('no se ha importado nada');
  expect(await db.transactions.toArray()).toEqual(before);
});

test('un libro de un solo año se importa completo, como siempre', async () => {
  const rep = await imp('Ficticio 2030.xlsx', [{ date: '2030-01' }, { date: '2030-02', items: [...ITEMS, ['Tambor', 3]] }]);
  expect(rep).toMatchObject({ created: 1, updated: 0, duplicates: 12 });
});

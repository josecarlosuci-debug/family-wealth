// Genera la copia de seguridad inicial a partir de los Excel reales (descifrados) de una carpeta privada.
// Uso: FW_DATA=/ruta/privada FW_OUT=/ruta/backup.json npx vitest run scripts/seed.test.ts
// Los datos reales NUNCA se guardan en este repositorio.
import 'fake-indexeddb/auto';
import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect } from 'vitest';
import { db } from '../src/db';
import { importFiles, ensureBase } from '../src/engine/sync';
import { exportBackup } from '../src/engine/backup';
import { Model, savings } from '../src/engine/metrics';
import { uid } from '../src/lib/id';

const dir = process.env.FW_DATA;

test.skipIf(!dir)('importa los Excel reales y genera la copia inicial', async () => {
  await ensureBase();
  // Perfil privado (reglas, nombres): vive en la carpeta de datos, nunca en el código.
  const profile = JSON.parse(readFileSync(`${dir}/profile.json`, 'utf8'));
  await db.settings.update('settings', { classifierProfile: profile });
  for (const [k, name] of Object.entries(profile.categoryNames ?? {})) await db.categories.update(`cat_${k}`, { name: name as string });
  const extra0 = JSON.parse(readFileSync(`${dir}/extra.json`, 'utf8'));
  for (const [id, name] of Object.entries(extra0.members ?? {})) await db.members.update(id, { name: name as string });
  const files = [2024, 2025, 2026].flatMap((y) => [
    { name: `Hoja de gastos familia FR ${y}.xlsx`, path: `${dir}/${y}.dec.xlsx` },
    { name: `Patrimonio ${y}.xlsx`, path: `${dir}/pat${y}.xlsx` },
  ]);
  const reps = await importFiles(files.map((f) => { const b = readFileSync(f.path); return { name: f.name, data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }));
  for (const r of reps) console.log(r.file, r.type, `+${r.created} ~${r.updated} =${r.duplicates} skip ${r.skipped}`, '\n  ' + r.warnings.join('\n  '));

  // Reimportar no debe duplicar nada
  const again = await importFiles(files.map((f) => { const b = readFileSync(f.path); return { name: f.name, data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }));
  expect(again.reduce((s, r) => s + r.created + r.updated, 0)).toBe(0);

  // Datos facilitados por el usuario (capturas del banco, 04-12-2026)
  const extra = JSON.parse(readFileSync(`${dir}/extra.json`, 'utf8'));
  const hip = (await db.liabilities.toArray()).find((l) => l.type === 'hipoteca')!;
  await db.liabilities.put({ ...hip, ...extra.hipoteca.liability });
  await db.liabilityBalances.put({ id: uid(), liabilityId: hip.id, ...extra.hipoteca.balance });
  const viv = { id: uid(), ...extra.vivienda.asset };
  await db.assets.put(viv);
  await db.valuations.put({ id: uid(), assetId: viv.id, ...extra.vivienda.valuation });
  await db.liabilities.update(hip.id, { securedAssetId: viv.id });
  const veh = (await db.assets.toArray()).find((a) => a.assetClass === 'vehiculo')!;
  await db.assets.put({ ...veh, ...extra.gle.asset });
  for (const v of extra.gle.valuations) await db.valuations.put({ id: uid(), assetId: veh.id, ...v });
  if (extra.prestamo) {
    const pre = (await db.liabilities.toArray()).find((l) => l.id !== hip.id && l.annualRate === 0)!;
    await db.liabilities.put({ ...pre, ...extra.prestamo.liability });
    await db.liabilityBalances.put({ id: uid(), liabilityId: pre.id, ...extra.prestamo.anchor });
    // Saldos a cierre de año (o del último mes con datos) a partir de las cuotas realmente anotadas
    const txs = (await db.transactions.toArray()).filter((t) => t.liabilityId === pre.id && t.date > extra.prestamo.anchor.date).sort((a, b) => a.date.localeCompare(b.date));
    let bal = extra.prestamo.anchor.outstanding;
    for (const [i, t] of txs.entries()) {
      bal -= t.amount;
      const next = txs[i + 1];
      if (!next || next.date.slice(0, 4) !== t.date.slice(0, 4)) {
        const end = `${t.date.slice(0, 7)}-${String(new Date(+t.date.slice(0, 4), +t.date.slice(5, 7), 0).getDate()).padStart(2, '0')}`;
        await db.liabilityBalances.put({ id: uid(), liabilityId: pre.id, date: end, outstanding: Math.round(bal * 100) / 100 });
      }
    }
    console.log('préstamo familiar: cuotas anotadas', txs.length, 'saldo', bal.toFixed(2));
  }

  for (const m of extra.manualTx ?? []) {
    const { asset, ...rest } = m;
    const a = (await db.assets.toArray()).find((x) => x.name === asset);
    if (!a) throw new Error(`Activo no encontrado: ${asset}`);
    await db.transactions.put({ id: uid(), ...rest, assetId: a.id, source: 'manual' });
  }

  const data = {
    transactions: await db.transactions.toArray(), categories: await db.categories.toArray(), assets: await db.assets.toArray(),
    valuations: await db.valuations.toArray(), liabilities: await db.liabilities.toArray(), liabilityBalances: await db.liabilityBalances.toArray(),
    budgets: [], goals: [], members: await db.members.toArray(), snapshots: [], plannedExpenses: [], recurring: [],
  };
  for (const scope of ['todo', 'comun', 'jc'] as const) {
    const m = new Model(data, scope);
    for (const y of [2024, 2025, 2026]) {
      const f = m.sumFlows(m.yearMonths(y))!;
      console.log(scope, y, 'ingresos', f.income.toFixed(0), 'gastos', f.expense.toFixed(0), 'intereses', f.interest.toFixed(0), 'principal', f.principal.toFixed(0), 'sin desglosar', f.debtUnsplit.toFixed(0), 'ahorro', savings(f).toFixed(0), 'transf', f.transfers.toFixed(0), 'inversión', f.invest.toFixed(0), 'compra activo', f.assetPurchase.toFixed(0));
    }
    const w = m.wealth('2026-11');
    console.log(scope, 'patrimonio nov-26', { activos: w.assets.toFixed(0), pasivos: w.liabilities.toFixed(0), neto: w.net.toFixed(0), liquidez: w.liquid.toFixed(0), financiero: w.financial.toFixed(0), incompletos: w.liabilitiesIncomplete });
  }
  if (process.env.FW_OUT) writeFileSync(process.env.FW_OUT, await exportBackup());
}, 120000);

import Dexie, { type Table } from 'dexie';
import type {
  Account, Asset, AuditEntry, Budget, Category, Goal, ImportBatch, Liability, LiabilityBalance,
  Member, PlannedExpense, Recurring, Settings, Snapshot, Transaction, Valuation,
} from './types';

export class FWDB extends Dexie {
  members!: Table<Member, string>;
  accounts!: Table<Account, string>;
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  assets!: Table<Asset, string>;
  valuations!: Table<Valuation, string>;
  liabilities!: Table<Liability, string>;
  liabilityBalances!: Table<LiabilityBalance, string>;
  budgets!: Table<Budget, string>;
  plannedExpenses!: Table<PlannedExpense, string>;
  goals!: Table<Goal, string>;
  recurring!: Table<Recurring, string>;
  snapshots!: Table<Snapshot, string>;
  audit!: Table<AuditEntry, number>;
  importBatches!: Table<ImportBatch, string>;
  settings!: Table<Settings, string>;

  constructor() {
    super('family-wealth');
    this.version(1).stores({
      members: 'id',
      accounts: 'id',
      categories: 'id, parentId, kind',
      transactions: 'id, date, kind, categoryId, accountId, memberId, liabilityId, assetId, fingerprint, importBatchId',
      assets: 'id, assetClass',
      valuations: 'id, assetId, date, [assetId+date]',
      liabilities: 'id',
      liabilityBalances: 'id, liabilityId, date',
      budgets: 'id, [year+month], categoryId',
      plannedExpenses: 'id, date',
      goals: 'id',
      recurring: 'id',
      snapshots: 'id, date',
      audit: '++id, ts, table',
      importBatches: 'id, ts',
      settings: 'id',
    });
  }
}

export const db = new FWDB();

export const DATA_TABLES = [
  'members', 'accounts', 'categories', 'transactions', 'assets', 'valuations', 'liabilities',
  'liabilityBalances', 'budgets', 'plannedExpenses', 'goals', 'recurring', 'snapshots',
  'importBatches', 'settings', 'audit',
] as const;
export type DataTable = (typeof DATA_TABLES)[number];

/** Escritura con historial de modificaciones. */
export async function save<T extends { id: string }>(table: Exclude<DataTable, 'audit'>, rec: T, summary?: string) {
  const t = db.table(table);
  const exists = await t.get(rec.id);
  await db.transaction('rw', t, db.audit, async () => {
    await t.put(rec);
    await db.audit.add({
      ts: new Date().toISOString(), table, action: exists ? 'update' : 'create', recordId: rec.id,
      summary: summary ?? (exists ? 'Modificado' : 'Creado'),
    });
  });
}

export async function remove(table: Exclude<DataTable, 'audit'>, id: string, summary?: string) {
  const t = db.table(table);
  await db.transaction('rw', t, db.audit, async () => {
    await t.delete(id);
    await db.audit.add({ ts: new Date().toISOString(), table, action: 'delete', recordId: id, summary: summary ?? 'Eliminado' });
  });
}

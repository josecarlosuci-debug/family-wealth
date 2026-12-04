import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { Model, type Data, type ScopeFilter } from './engine/metrics';
import { ensureBase } from './engine/sync';
import type { YM } from './lib/format';
import { NAMES, SCOPE_LABEL, type Settings } from './types';
import { setProfile } from './engine/classify';

async function loadAll(): Promise<Data> {
  const [transactions, categories, assets, valuations, liabilities, liabilityBalances, budgets, goals, members, snapshots, plannedExpenses, recurring, settings] =
    await Promise.all([
      db.transactions.toArray(), db.categories.toArray(), db.assets.toArray(), db.valuations.toArray(), db.liabilities.toArray(),
      db.liabilityBalances.toArray(), db.budgets.toArray(), db.goals.toArray(), db.members.toArray(), db.snapshots.toArray(),
      db.plannedExpenses.toArray(), db.recurring.toArray(), db.settings.get('settings'),
    ]);
  // Nombres visibles y reglas de importación: salen de los datos, no del código.
  SCOPE_LABEL.jc = members.find((m) => m.id === 'm_jc')?.name || 'Titular';
  NAMES.pareja = members.find((m) => m.id !== 'm_jc' && m.role === 'adulto')?.name || 'Pareja';
  setProfile(settings?.classifierProfile);
  return { transactions, categories, assets, valuations, liabilities, liabilityBalances, budgets, goals, members, snapshots, plannedExpenses, recurring, settings };
}

interface Ctx {
  data: Data | undefined;
  model: Model | undefined;
  total: Model | undefined; // siempre ámbito «todo», para comparativas
  scope: ScopeFilter;
  setScope: (s: ScopeFilter) => void;
  month: YM | null;
  setMonth: (m: YM) => void;
  settings: Settings | undefined;
  dark: boolean;
}
const C = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  useEffect(() => { void ensureBase(); }, []);
  const data = useLiveQuery(loadAll, [], undefined);
  const [scope, setScope] = useState<ScopeFilter>(() => (localStorage.getItem('fw.scope') as ScopeFilter) || 'todo');
  const [month, setMonthState] = useState<YM | null>(null);
  useEffect(() => localStorage.setItem('fw.scope', scope), [scope]);
  const model = useMemo(() => (data ? new Model(data, scope) : undefined), [data, scope]);
  const total = useMemo(() => (data ? (scope === 'todo' ? model : new Model(data, 'todo')) : undefined), [data, scope, model]);
  const effMonth = month ?? model?.defaultMonth() ?? null;
  const theme = data?.settings?.theme ?? 'system';
  const [sysDark, setSysDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const h = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq?.addEventListener('change', h);
    return () => mq?.removeEventListener('change', h);
  }, []);
  const dark = theme === 'dark' || (theme === 'system' && sysDark);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); }, [dark]);
  return (
    <C.Provider value={{ data, model, total, scope, setScope, month: effMonth, setMonth: setMonthState, settings: data?.settings, dark }}>
      {children}
    </C.Provider>
  );
}

export function useStore() {
  const c = useContext(C);
  if (!c) throw new Error('StoreProvider ausente');
  return c;
}
export const useDark = () => useContext(C)?.dark ?? false;

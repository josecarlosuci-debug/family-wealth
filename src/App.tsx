import { SCOPE_LABEL } from './types';
import { useEffect, useState, type ReactNode } from 'react';
import { StoreProvider, useStore } from './store';
import { Seg } from './components/ui';
import { ymLabel } from './lib/format';
import { db } from './db';
import Dashboard from './pages/Dashboard';
import Ingresos from './pages/Ingresos';
import Gastos from './pages/Gastos';
import Presupuesto from './pages/Presupuesto';
import Balance from './pages/Balance';
import Deuda from './pages/Deuda';
import Inversiones from './pages/Inversiones';
import Objetivos from './pages/Objetivos';
import Proyecciones from './pages/Proyecciones';
import Indicadores from './pages/Indicadores';
import Movimientos from './pages/Movimientos';
import Datos from './pages/Datos';
import Ajustes from './pages/Ajustes';
import type { ScopeFilter } from './engine/metrics';

const NAV: { id: string; label: string; icon: string; el: () => ReactNode; group?: string }[] = [
  { id: 'dashboard', label: 'Resumen', icon: '◎', el: () => <Dashboard /> },
  { id: 'ingresos', label: 'Ingresos', icon: '↗', el: () => <Ingresos />, group: 'Flujos' },
  { id: 'gastos', label: 'Gastos', icon: '↘', el: () => <Gastos /> },
  { id: 'presupuesto', label: 'Presupuesto', icon: '▤', el: () => <Presupuesto /> },
  { id: 'movimientos', label: 'Movimientos', icon: '≡', el: () => <Movimientos /> },
  { id: 'balance', label: 'Balance patrimonial', icon: '⚖', el: () => <Balance />, group: 'Patrimonio' },
  { id: 'deuda', label: 'Hipoteca y deuda', icon: '⌂', el: () => <Deuda /> },
  { id: 'inversiones', label: 'Inversiones y rentas', icon: '◔', el: () => <Inversiones /> },
  { id: 'objetivos', label: 'Objetivos', icon: '◎', el: () => <Objetivos />, group: 'Planificación' },
  { id: 'proyecciones', label: 'Proyecciones', icon: '⟿', el: () => <Proyecciones /> },
  { id: 'indicadores', label: 'Salud financiera', icon: '♥', el: () => <Indicadores /> },
  { id: 'datos', label: 'Datos y copias', icon: '⇅', el: () => <Datos />, group: 'Sistema' },
  { id: 'ajustes', label: 'Ajustes', icon: '⚙', el: () => <Ajustes /> },
];

function useRoute() {
  const get = () => location.hash.replace(/^#\/?/, '') || 'dashboard';
  const [r, setR] = useState(get);
  useEffect(() => {
    const h = () => setR(get());
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, []);
  return r;
}

function Shell() {
  const route = useRoute();
  const { model, scope, setScope, month, setMonth, data, dark } = useStore();
  const [open, setOpen] = useState(false);
  const page = NAV.find((n) => n.id === route) ?? NAV[0];
  const toggleTheme = () => db.settings.update('settings', { theme: dark ? 'light' : 'dark' });
  const empty = data && data.transactions.length === 0 && data.valuations.length === 0;
  return (
    <div className="flex min-h-full">
      <aside className={`fixed inset-y-0 left-0 z-40 w-64 transform border-r border-slate-200 bg-white px-3 py-4 transition dark:border-white/10 dark:bg-[#0e1528] lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="mb-6 flex items-center gap-2 px-2">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 text-sm font-bold text-white">FW</div>
          <div>
            <p className="text-sm font-semibold leading-tight">Family Wealth</p>
            <p className="text-[11px] text-slate-500">Finanzas y Patrimonio</p>
          </div>
        </div>
        <nav className="space-y-0.5">
          {NAV.map((n) => (
            <div key={n.id}>
              {n.group && <p className="mb-1 mt-4 px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{n.group}</p>}
              <a href={`#/${n.id}`} onClick={() => setOpen(false)} className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition ${page.id === n.id ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`}>
                <span className="w-4 text-center opacity-70">{n.icon}</span>{n.label}
              </a>
            </div>
          ))}
        </nav>
        <p className="absolute bottom-4 left-5 right-5 text-[10px] leading-snug text-slate-400">Datos guardados solo en este navegador. Sin conexión a internet.</p>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white/80 px-3 py-2 backdrop-blur dark:border-white/10 dark:bg-[#0b1020]/80 sm:px-6">
          <button className="btn-ghost lg:hidden" onClick={() => setOpen(true)} aria-label="Menú">☰</button>
          <Seg<ScopeFilter> value={scope} onChange={setScope} options={[['todo', 'Total'], ['comun', 'Común'], ['jc', SCOPE_LABEL.jc]]} />
          {model && model.months.length > 0 && (
            <select className="input !w-auto" value={month ?? ''} onChange={(e) => setMonth(e.target.value)}>
              {[...model.months].reverse().map((m) => <option key={m} value={m}>{ymLabel(m)}</option>)}
            </select>
          )}
          <div className="ml-auto flex items-center gap-1">
            <button className="btn-ghost" onClick={() => window.print()} title="Generar informe PDF (imprimir › Guardar como PDF)">⎙ PDF</button>
            <button className="btn-ghost" onClick={toggleTheme} title="Modo claro / oscuro">{dark ? '☀' : '☾'}</button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-3 sm:p-6">
          {!data ? <p className="text-sm text-slate-500">Cargando…</p> : empty && page.id !== 'datos' && page.id !== 'ajustes' ? <Welcome /> : page.el()}
        </main>
      </div>
    </div>
  );
}

function Welcome() {
  return (
    <div className="mx-auto mt-16 max-w-xl text-center">
      <h1 className="text-2xl font-semibold">Bienvenido a Family Wealth</h1>
      <p className="mt-3 text-sm text-slate-500">Todavía no hay datos. Restaura la copia inicial (<em>family-wealth-datos-iniciales.json</em>) o importa tus hojas de gastos y patrimonio.</p>
      <a className="btn-primary mt-6" href="#/datos">Ir a Datos y copias</a>
    </div>
  );
}

export default function App() {
  return <StoreProvider><Shell /></StoreProvider>;
}

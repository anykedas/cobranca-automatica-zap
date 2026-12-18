import React, { useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import api from '../services/api.js';

type Dispatch = { id: string; type: string; status: string; dueDate: string; createdAt: string; attempts: number; lastError?: string | null; customer: { name: string; phone: string; originNumber: string } };
type Simulation = { id: string; runDate: string; mode: string; planned: number; skipped: number; reasons?: unknown; createdAt: string };
type Audit = { id: string; actorId: string; actor?: { name: string; email: string }; action: string; fields: string[]; result: string; createdAt: string };
const date = (value: string) => new Date(value).toLocaleString('pt-BR');

export const Dispatches: React.FC = () => {
  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [simulations, setSimulations] = useState<Simulation[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [error, setError] = useState('');
  const load = async () => {
    setError('');
    try {
      const [outbox, simulated, history] = await Promise.all([
        api.get('/admin/meta/dispatches?limit=100'), api.get('/admin/meta/simulations?limit=100'), api.get('/admin/meta/audit?limit=50')
      ]);
      setDispatches(outbox.data.dispatches || []); setSimulations(simulated.data.simulations || []); setAudit(history.data.audit || []);
    } catch (e: any) { setError(e.response?.data?.error || 'Não foi possível carregar o acompanhamento da integração.'); }
  };
  useEffect(() => { void load(); }, []);
  return <div className="mx-auto max-w-6xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-900">Envios e auditoria Meta</h2><p className="text-sm text-slate-500">Acompanhe filas, simulações e alterações administrativas sem expor segredos.</p></div><button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm font-semibold"><RefreshCw className="h-4 w-4" />Atualizar</button></div>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><header className="border-b p-4"><h3 className="font-bold">Fila D-1 / D+1</h3></header><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Contato</th><th className="p-3">Origem</th><th className="p-3">Etapa</th><th className="p-3">Estado</th><th className="p-3">Tentativas</th><th className="p-3">Criado em</th></tr></thead><tbody>{dispatches.map((item) => <tr key={item.id} className="border-t"><td className="p-3"><b>{item.customer.name}</b><span className="block text-xs text-slate-500">{item.customer.phone}</span></td><td className="p-3">Número {item.customer.originNumber === 'ONE' ? '1' : item.customer.originNumber === 'TWO' ? '2' : '?'}</td><td className="p-3">{item.type}</td><td className="p-3">{item.status}{item.lastError && <span className="block max-w-60 text-xs text-rose-700">{item.lastError}</span>}</td><td className="p-3">{item.attempts}</td><td className="p-3">{date(item.createdAt)}</td></tr>)}{dispatches.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-slate-400">Nenhum envio registrado.</td></tr>}</tbody></table></div></section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><header className="flex items-center gap-2 border-b p-4"><Activity className="h-4 w-4 text-blue-600" /><h3 className="font-bold">Simulações e descartes</h3></header><div className="divide-y">{simulations.map((item) => <article key={item.id} className="flex flex-wrap justify-between gap-2 p-4 text-sm"><div><b>{date(item.runDate)}</b><p className="text-xs text-slate-500">Modo {item.mode} · previstos {item.planned} · descartados {item.skipped}</p></div><code className="max-w-full overflow-auto rounded bg-slate-50 px-2 py-1 text-[10px] text-slate-600">{JSON.stringify(item.reasons || {})}</code></article>)}{simulations.length === 0 && <p className="p-8 text-center text-sm text-slate-400">Nenhuma simulação registrada.</p>}</div></section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><header className="border-b p-4"><h3 className="font-bold">Auditoria administrativa</h3></header><div className="divide-y">{audit.map((item) => <article key={item.id} className="grid gap-1 p-3 text-xs sm:grid-cols-[1fr_1.3fr_1fr_2fr_1fr]"><span>{date(item.createdAt)}</span><span>{item.actor?.name || item.actor?.email || item.actorId}</span><span>{item.action}</span><span>Campos: {item.fields.join(', ')}</span><span>{item.result}</span></article>)}{audit.length === 0 && <p className="p-8 text-center text-sm text-slate-400">Nenhuma alteração registrada.</p>}</div></section>
  </div>;
};

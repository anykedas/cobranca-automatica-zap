import React, { useEffect, useState } from 'react';
import { Users, Clock, AlertTriangle, CheckCircle2, CalendarDays, TrendingUp, ArrowRight, Wallet, MessageCircle, ClipboardList } from 'lucide-react';
import { StatCard } from '../components/StatCard.js';
import { DashboardStats, Customer, Payment } from '../types/index.js';
import api from '../services/api.js';
import { formatDateOnly } from '../utils/date.js';

type CustomerNavigationFilter = { dueFilter?: 'ALL' | 'OVERDUE' | 'TODAY' | 'TOMORROW'; contactFilter?: 'ALL' | 'AWAITING' | 'SENT_TODAY'; statusFilter?: 'ALL' | 'ACTIVE' | 'INACTIVE' };
interface DashboardProps { onNavigateToCustomers: (filters: CustomerNavigationFilter) => void; onOpenPayModal: (customer: Customer) => void; }

export const Dashboard: React.FC<DashboardProps> = ({ onNavigateToCustomers }) => {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [priorityCustomers, setPriorityCustomers] = useState<Customer[]>([]);
  const [recentPayments, setRecentPayments] = useState<Payment[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setIsLoading(true);
      try {
        const [statsRes, overdueRes, todayRes, tomorrowRes, paymentsRes] = await Promise.all([
          api.get<DashboardStats>('/stats/dashboard'),
          api.get<{ customers: Customer[] }>('/customers?dueFilter=OVERDUE&limit=5'),
          api.get<{ customers: Customer[] }>('/customers?dueFilter=TODAY&limit=5'),
          api.get<{ customers: Customer[] }>('/customers?dueFilter=TOMORROW&limit=5'),
          api.get<{ payments: Payment[] }>('/payments/recent?limit=5')
        ]);
        if (!active) return;
        setStats(statsRes.data);
        const merged = [...overdueRes.data.customers, ...todayRes.data.customers, ...tomorrowRes.data.customers]
          .filter((customer, index, all) => all.findIndex(item => item.id === customer.id) === index)
          .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()).slice(0, 7);
        setPriorityCustomers(merged);
        setRecentPayments(paymentsRes.data.payments);
      } catch (error) { console.error('Erro ao carregar dados do dashboard:', error); }
      finally { if (active) setIsLoading(false); }
    };
    load();
    return () => { active = false; };
  }, []);

  const money = (value: number | string | null | undefined) => 'R$ ' + Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const getDueLabel = (customer: Customer) => {
    const due = new Date(customer.dueDate), today = new Date();
    const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const diff = Math.round((day(due) - day(today)) / 86400000);
    if (diff < 0) return Math.abs(diff) + ' dia(s) em atraso';
    if (diff === 0) return 'Vence hoje';
    if (diff === 1) return 'Vence amanhã';
    return 'Vence em ' + diff + ' dias';
  };

  return <div className="space-y-6">
    <section aria-label="Atalhos operacionais">
      <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
        <div><h2 className="text-lg font-bold text-slate-800">Visão operacional</h2><p className="text-sm text-slate-500">Acesse diretamente os clientes que precisam de atenção.</p></div>
        <span className="text-xs text-slate-400">Selecione um indicador para abrir a lista</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
        <StatCard title="Clientes vencidos" value={stats?.overdueCustomers ?? 0} icon={AlertTriangle} variant="rose" description="Pagamentos em atraso · abrir lista" onClick={() => onNavigateToCustomers({ dueFilter: 'OVERDUE' })} />
        <StatCard title="Vencem hoje" value={stats?.dueTodayCustomers ?? 0} icon={Clock} variant="amber" description="Vencimento nesta data · abrir lista" onClick={() => onNavigateToCustomers({ dueFilter: 'TODAY' })} />
        <StatCard title="Vencem amanhã" value={stats?.dueTomorrowCustomers ?? 0} icon={CalendarDays} variant="amber" description="Vencimento no próximo dia · abrir lista" onClick={() => onNavigateToCustomers({ dueFilter: 'TOMORROW' })} />
        <StatCard title="Aguardando contato" value={stats?.awaitingContacts ?? 0} icon={MessageCircle} variant="blue" description="WhatsApp aberto, sem confirmação" onClick={() => onNavigateToCustomers({ contactFilter: 'AWAITING' })} />
        <StatCard title="Contatados hoje" value={stats?.confirmedContactsToday ?? 0} icon={CheckCircle2} variant="emerald" description="Contato confirmado manualmente" onClick={() => onNavigateToCustomers({ contactFilter: 'SENT_TODAY' })} />
        <StatCard title="Clientes ativos" value={stats?.activeCustomers ?? 0} icon={Users} variant="slate" description="Ver toda a carteira ativa" onClick={() => onNavigateToCustomers({ statusFilter: 'ACTIVE' })} />
      </div>
    </section>

    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-5 py-4 sm:px-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><div className="p-2.5 rounded-xl bg-rose-50 text-rose-600"><ClipboardList className="w-5 h-5" /></div><div><h3 className="font-bold text-slate-800">Precisam da sua atenção</h3><p className="text-xs text-slate-500">Atrasos primeiro, depois vencimentos de hoje e amanhã.</p></div></div>
        <button type="button" onClick={() => onNavigateToCustomers({ statusFilter: 'ACTIVE' })} className="text-sm font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1">Ver clientes <ArrowRight className="w-4 h-4" /></button>
      </div>
      {isLoading ? <div className="p-8 text-center text-sm text-slate-400">Carregando prioridades...</div> : priorityCustomers.length === 0 ? <div className="py-10 px-5 text-center"><CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-2" /><p className="text-sm font-semibold text-slate-700">Nenhum vencimento exige atenção agora.</p><p className="text-xs text-slate-400 mt-1">Os clientes ativos estão em dia.</p></div> : <div className="divide-y divide-slate-100">
        {priorityCustomers.map(customer => {
          const due = new Date(customer.dueDate), today = new Date();
          const overdue = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
          const dueFilter = overdue ? 'OVERDUE' : due.getDate() === today.getDate() && due.getMonth() === today.getMonth() && due.getFullYear() === today.getFullYear() ? 'TODAY' : 'TOMORROW';
          return <button key={customer.id} type="button" onClick={() => onNavigateToCustomers({ dueFilter })} className="w-full px-5 py-3 sm:px-6 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors">
            <div className="min-w-0"><p className="text-sm font-semibold text-slate-800 truncate">{customer.name}</p><p className={'text-xs mt-0.5 ' + (overdue ? 'text-rose-600' : 'text-slate-500')}>{getDueLabel(customer)} <span className="text-slate-300 mx-1">·</span> {customer.phone}</p></div>
            <div className="flex items-center gap-3 shrink-0"><span className="text-sm font-bold text-slate-700">{money(customer.amount)}</span><ArrowRight className="w-4 h-4 text-slate-400" /></div>
          </button>;
        })}
      </div>}
    </section>

    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-5 py-4 sm:px-6 border-b border-slate-100 flex items-center gap-3"><div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600"><TrendingUp className="w-5 h-5" /></div><div><h3 className="font-bold text-slate-800">Pagamentos recentes</h3><p className="text-xs text-slate-500">Últimas baixas registradas no sistema.</p></div></div>
      {recentPayments.length === 0 ? <div className="py-8 text-center"><Wallet className="w-8 h-8 text-slate-300 mx-auto mb-2" /><p className="text-sm text-slate-500">Nenhum pagamento registrado ainda.</p></div> : <div className="divide-y divide-slate-100">
        {recentPayments.map(payment => <div key={payment.id} className="px-5 py-3 sm:px-6 flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-sm font-semibold text-slate-800 truncate">{payment.customer?.name || 'Cliente'}</p><p className="text-xs text-slate-400">{formatDateOnly(payment.paidAt)} · {new Date(payment.paidAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p></div><span className="text-sm font-bold text-emerald-600 shrink-0">+ {money(payment.amount)}</span></div>)}
      </div>}
    </section>
  </div>;
};
import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight, Check, CheckCircle2, Clock3, ExternalLink, List, Loader2,
  MessageCircle, Search, Smartphone, RotateCcw, Users, X
} from 'lucide-react';
import api from '../services/api.js';

type ProgressStatus = 'PENDING' | 'OPENED' | 'COMPLETED';
type Mode = 'automatic' | 'manual';
interface ContactItem {
  id: string;
  customerId: string;
  status: ProgressStatus;
  openedAt: string | null;
  completedAt: string | null;
  customer: {
    id: string;
    name: string;
    phone: string;
    dueDate: string;
    status: 'ACTIVE' | 'INACTIVE';
    amount: number | string | null;
    originNumber?: 'ONE' | 'TWO' | 'UNKNOWN';
    channel?: 'MANUAL' | 'OFFICIAL';
  };
}
interface Summary { total: number; pending: number; opened: number; completed: number; }
type Filter = 'ACTIVE' | 'ALL' | 'PENDING' | 'OPENED' | 'COMPLETED';

const dateLabel = (value: string) => new Date(value).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const moneyLabel = (value: number | string | null) => value == null ? 'Não informado' : Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const phoneDigits = (phone: string) => {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) digits = '55' + digits;
  return digits;
};
const whatsappDesktopUrl = (phone: string, message: string) => 'whatsapp://send?phone=' + phoneDigits(phone) + '&text=' + encodeURIComponent(message);
const DEFAULT_MESSAGE = 'Olá {nome}! Tudo bem?\n\nEstou entrando em contato para informar que meu número anterior foi bloqueado e, por isso, estou utilizando este novo número para continuar nosso atendimento.\n\nA partir de agora, este será meu número de contato. Peço, por gentileza, que salve este número na sua agenda para facilitar nossas próximas conversas.\n\nQualquer dúvida ou necessidade, pode falar comigo por aqui.\n\nObrigado pela compreensão!';

export const ContactCenter: React.FC<{ onNavigateToOfficial?: (customerId: string) => void }> = ({ onNavigateToOfficial }) => {
  const [items, setItems] = useState<ContactItem[]>([]);
  const [summary, setSummary] = useState<Summary>({ total: 0, pending: 0, opened: 0, completed: 0 });
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('contact_center_mode') as Mode) || 'automatic');
  const [filter, setFilter] = useState<Filter>('ACTIVE');
  const [search, setSearch] = useState('');
  const [messageTemplate, setMessageTemplate] = useState(() => localStorage.getItem('contact_center_message_template') || DEFAULT_MESSAGE);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [canInstall, setCanInstall] = useState(!!(window as any).__pwaInstallPrompt);

  const refresh = async () => {
    const response = await api.get('/contact-center');
    setItems(response.data.items);
    setSummary(response.data.summary);
  };

  useEffect(() => {
    Promise.all([refresh(), api.get('/settings').then((response) => {
      const shared = response.data.settings?.find((item: { key: string }) => item.key === 'CONTACT_CENTER_MESSAGE')?.value;
      if (shared) { setMessageTemplate(shared); localStorage.setItem('contact_center_message_template', shared); }
    })]).catch(() => setNotice('Não foi possível carregar os contatos. Verifique sua conexão.'))
      .finally(() => setLoading(false));
  }, []);

  const saveMessageTemplate = async () => {
    setSavingTemplate(true);
    try {
      await api.put('/settings', { CONTACT_CENTER_MESSAGE: messageTemplate });
      localStorage.setItem('contact_center_message_template', messageTemplate);
      setNotice('Mensagem padrão salva no servidor para os dispositivos conectados.');
    } catch (error: any) {
      setNotice(error.response?.data?.error || 'Não foi possível salvar a mensagem padrão.');
    } finally { setSavingTemplate(false); }
  };

  useEffect(() => {
    localStorage.setItem('contact_center_mode', mode);
  }, [mode]);

  useEffect(() => {
    const onInstallAvailable = () => setCanInstall(true);
    const onInstalled = () => setCanInstall(false);
    window.addEventListener('pwa-install-available', onInstallAvailable);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('pwa-install-available', onInstallAvailable);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const current = useMemo(() => items.find((item) => item.status !== 'COMPLETED') || null, [items]);
  const filteredItems = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return items.filter((item) => {
      if (filter === 'ACTIVE' && item.status === 'COMPLETED') return false;
      if (filter !== 'ALL' && filter !== 'ACTIVE' && item.status !== filter) return false;
      if (!term) return true;
      return item.customer.name.toLocaleLowerCase('pt-BR').includes(term) || item.customer.phone.replace(/\D/g, '').includes(term.replace(/\D/g, ''));
    });
  }, [items, filter, search]);

  const progressPercent = summary.total ? Math.round((summary.completed / summary.total) * 100) : 0;

  const openWhatsApp = async (item: ContactItem) => {
    if (item.customer.channel === 'OFFICIAL') {
      onNavigateToOfficial?.(item.customerId);
      setNotice('Abrindo a conversa do número oficial no sistema.');
      return;
    }
    const digits = phoneDigits(item.customer.phone);
    if (!digits || digits.length < 12) {
      setNotice('O telefone deste cadastro parece inv?lido. Confira o n?mero antes de continuar.');
      return;
    }
    setBusyId(item.customerId);
    setNotice('');
    const message = messageTemplate.split('{nome}').join(item.customer.name);
    // Inicia o registro e aciona o protocolo no pr?prio clique.
    const trackingRequest = api.post('/contact-center/' + item.customerId + '/open');
    window.location.assign(whatsappDesktopUrl(item.customer.phone, message));
    try {
      await trackingRequest;
      await refresh();
    } catch (error: any) {
      setNotice(error.response?.data?.error || 'N?o foi poss?vel registrar a abertura do contato.');
    } finally {
      setBusyId(null);
    }
  };

  const completeContact = async (item: ContactItem) => {
    setBusyId(item.customerId);
    setNotice('');
    try {
      await api.post('/contact-center/' + item.customerId + '/complete');
      await refresh();
      setNotice('Contato concluído. O próximo cliente já está preparado.');
    } catch {
      setNotice('Não foi possível salvar a conclusão. Tente novamente.');
    } finally {
      setBusyId(null);
    }
  };

  const reopenContact = async (item: ContactItem) => {
    setBusyId(item.customerId);
    try {
      await api.post('/contact-center/' + item.customerId + '/reopen');
      await refresh();
      setNotice('Contato reaberto e disponível novamente na sequência.');
    } catch {
      setNotice('Não foi possível reabrir este contato.');
    } finally {
      setBusyId(null);
    }
  };

  const installApp = async () => {
    const promptEvent = (window as any).__pwaInstallPrompt;
    if (!promptEvent) return;
    promptEvent.prompt();
    await promptEvent.userChoice;
    (window as any).__pwaInstallPrompt = null;
    setCanInstall(false);
  };

  const statusPill = (status: ProgressStatus) => {
    if (status === 'COMPLETED') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"><CheckCircle2 size={13} /> Concluído</span>;
    if (status === 'OPENED') return <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700"><Clock3 size={13} /> WhatsApp aberto</span>;
    return <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600"><Clock3 size={13} /> Pendente</span>;
  };

  if (loading) return <div className="flex min-h-[55vh] items-center justify-center text-slate-500"><Loader2 className="mr-2 animate-spin" /> Carregando sua central...</div>;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 pb-10">
      <section className="overflow-hidden rounded-[28px] bg-slate-950 text-white shadow-xl shadow-slate-900/10">
        <div className="relative p-5 sm:p-7">
          <div className="pointer-events-none absolute -right-12 -top-24 h-64 w-64 rounded-full bg-emerald-500/20 blur-3xl" />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-[11px] font-semibold tracking-wide text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> CENTRAL DE CONTATOS
              </div>
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Sua próxima conversa, sem perder o ritmo.</h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-300">Envie a mensagem pelo WhatsApp Desktop e confirme aqui para retirar o cliente da fila. Seu progresso fica salvo.</p>
            </div>
            {canInstall ? (
              <button onClick={installApp} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-slate-900 shadow-lg transition hover:bg-emerald-50">
                <Smartphone size={18} /> Instalar no computador
              </button>
            ) : !((window.matchMedia('(display-mode: standalone)').matches) || (navigator as any).standalone === true) ? (
              <p className="max-w-xs text-xs leading-relaxed text-slate-300">Para instalar no computador: use o ícone de instalação na barra de endereço ou o menu do Chrome/Edge e escolha <strong>Instalar aplicativo</strong>.</p>
            ) : null}
          </div>
          <div className="relative mt-7 grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-3 sm:p-4"><p className="text-xs text-slate-400">Todos</p><p className="mt-1 text-2xl font-bold">{summary.total}</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-3 sm:p-4"><p className="text-xs text-slate-400">Pendentes</p><p className="mt-1 text-2xl font-bold text-amber-300">{summary.pending + summary.opened}</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-3 sm:p-4"><p className="text-xs text-slate-400">Concluídos</p><p className="mt-1 text-2xl font-bold text-emerald-300">{summary.completed}</p></div>
          </div>
          <div className="relative mt-4">
            <div className="mb-2 flex items-center justify-between text-xs"><span className="font-medium text-slate-300">Progresso da rodada</span><strong className="text-emerald-300">{progressPercent}%</strong></div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all duration-500" style={{ width: progressPercent + '%' }} /></div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Mensagem padr?o do WhatsApp</h3>
            <p className="mt-1 text-xs text-slate-500">Edite ? vontade. O texto fica salvo neste computador e abre preenchido para voc? revisar e enviar.</p>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">Use <code>{'{nome}'}</code> para inserir o nome do cliente</span>
        </div>
        <textarea
          value={messageTemplate}
          onChange={(event) => {
            setMessageTemplate(event.target.value);
            localStorage.setItem('contact_center_message_template', event.target.value);
          }}
          rows={7}
          aria-label="Mensagem padr?o enviada pr?-preenchida ao abrir o WhatsApp"
          className="mt-3 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm leading-relaxed text-slate-700 outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-2 focus:ring-emerald-100"
        />
        <button onClick={() => void saveMessageTemplate()} disabled={savingTemplate} className="mt-3 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">{savingTemplate ? 'Salvando…' : 'Salvar mensagem para o sistema'}</button>
        <p className="mt-2 text-[11px] text-slate-400">A mensagem n?o ? enviada automaticamente. No WhatsApp Desktop, confira o texto e clique em Enviar.</p>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-full rounded-2xl border border-slate-200 bg-white p-1 shadow-sm sm:w-auto">
          <button onClick={() => setMode('automatic')} className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition sm:flex-none ${mode === 'automatic' ? 'bg-slate-900 text-white shadow' : 'text-slate-500 hover:bg-slate-50'}`}><ArrowRight size={16} /> Automático</button>
          <button onClick={() => setMode('manual')} className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition sm:flex-none ${mode === 'manual' ? 'bg-slate-900 text-white shadow' : 'text-slate-500 hover:bg-slate-50'}`}><List size={16} /> Lista manual</button>
        </div>
        <div className="text-xs text-slate-500">Ordem: vencimentos mais antigos primeiro · ativos e inativos</div>
      </div>

      {notice && <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Fechar aviso"><X size={16} /></button></div>}

      {mode === 'automatic' ? (
        current ? (
          <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400"><Users size={15} /> Próximo contato da fila</div>
              {statusPill(current.status)}
            </div>
            <div className="mt-6 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h3 className="break-words text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{current.customer.name}</h3>
                <p className="mt-2 text-base font-medium text-slate-500">{current.customer.phone}</p>
                <div className="mt-5 grid grid-cols-2 gap-3 sm:max-w-md">
                  <div className="rounded-2xl bg-slate-50 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Vencimento</p><p className="mt-1 text-sm font-bold text-slate-800">{dateLabel(current.customer.dueDate)}</p></div>
                  <div className="rounded-2xl bg-slate-50 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Valor cadastrado</p><p className="mt-1 text-sm font-bold text-slate-800">{moneyLabel(current.customer.amount)}</p></div>
                </div>
                <div className="mt-3 flex items-center gap-2 text-xs text-slate-500"><span className={`h-2 w-2 rounded-full ${current.customer.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-slate-400'}`} /> Cliente {current.customer.status === 'ACTIVE' ? 'ativo' : 'inativo'}</div>
              </div>
              <div className="w-full rounded-2xl bg-emerald-50 p-4 sm:max-w-xs">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-900"><MessageCircle size={18} /> Contato manual</div>
                <p className="mt-2 text-xs leading-relaxed text-emerald-800">O aplicativo oficial WhatsApp Desktop será aberto. Nenhuma mensagem será enviada automaticamente.</p>
                {current.status === 'PENDING' ? (
                  <button disabled={busyId === current.customerId} onClick={() => openWhatsApp(current)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:opacity-60">
                    {busyId === current.customerId ? <Loader2 className="animate-spin" size={17} /> : <ExternalLink size={17} />} Abrir no WhatsApp Desktop
                  </button>
                ) : (
                  <>
                    <p className="mt-4 rounded-xl border border-amber-200 bg-amber-100/70 p-3 text-xs font-medium leading-relaxed text-amber-900">Conversa aberta em {current.openedAt ? new Date(current.openedAt).toLocaleString('pt-BR') : 'data não registrada'}. Ao concluir, o próximo cliente será exibido.</p>
                    <button disabled={busyId === current.customerId} onClick={() => completeContact(current)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:opacity-60">
                      {busyId === current.customerId ? <Loader2 className="animate-spin" size={17} /> : <Check size={17} />} Mensagem enviada · próximo cliente
                    </button>
                    <button disabled={busyId === current.customerId} onClick={() => openWhatsApp(current)} className="mt-2 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">Abrir no WhatsApp Desktop novamente</button>
                  </>
                )}
              </div>
            </div>
            <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-400"><span>{summary.completed} de {summary.total} contatos concluídos</span><span>Fila ordenada por vencimento</span></div>
          </section>
        ) : (
          <section className="rounded-[28px] border border-emerald-200 bg-emerald-50 p-8 text-center">
            <CheckCircle2 className="mx-auto text-emerald-600" size={42} />
            <h3 className="mt-3 text-xl font-bold text-emerald-950">Todos os contatos foram concluídos</h3>
            <p className="mt-2 text-sm text-emerald-800">A rodada atual está finalizada. Você pode revisar os contatos na lista manual.</p>
            <button onClick={() => setMode('manual')} className="mt-5 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white">Ver lista completa</button>
          </section>
        )
      ) : (
        <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
          <div className="space-y-3 border-b border-slate-100 p-4 sm:p-5">
            <div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome ou telefone..." className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 text-sm outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-2 focus:ring-emerald-100" /></div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {(['ACTIVE', 'PENDING', 'OPENED', 'COMPLETED', 'ALL'] as Filter[]).map((value) => <button key={value} onClick={() => setFilter(value)} className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold transition ${filter === value ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{value === 'ACTIVE' ? 'Em andamento' : value === 'ALL' ? 'Todos' : value === 'PENDING' ? 'Não iniciados' : value === 'OPENED' ? 'WhatsApp aberto' : 'Concluídos'}</button>)}
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {filteredItems.map((item) => (
              <div key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-bold text-slate-900">{item.customer.name}</p>{statusPill(item.status)}</div>
                  <p className="mt-1 text-xs text-slate-500">{item.customer.phone} · Vencimento {dateLabel(item.customer.dueDate)} · {item.customer.status === 'ACTIVE' ? 'Ativo' : 'Inativo'}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {item.status === 'COMPLETED' ? (
                    <button disabled={busyId === item.customerId} onClick={() => reopenContact(item)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"><RotateCcw size={14} /> Reabrir</button>
                  ) : (
                    <>
                      <button disabled={busyId === item.customerId} onClick={() => openWhatsApp(item)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"><MessageCircle size={14} /> Abrir WhatsApp Desktop</button>
                      <button disabled={busyId === item.customerId} onClick={() => completeContact(item)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"><Check size={14} /> Mensagem enviada · retirar da fila</button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {!filteredItems.length && <div className="p-10 text-center text-sm text-slate-400">Nenhum contato encontrado com esse filtro.</div>}
          </div>
          <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-500 sm:px-5">Exibindo {filteredItems.length} de {summary.total} clientes · Todos os cadastros são incluídos.</div>
        </section>
      )}
    </div>
  );
};

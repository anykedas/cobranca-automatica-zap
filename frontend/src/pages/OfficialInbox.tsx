import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Loader2, MessageCircle, Paperclip, RefreshCw, Search, Send, Users, X } from 'lucide-react';
import api from '../services/api.js';

type Conversation = { id: string; phone: string; customer: { id: string; name: string; originNumber: string; migrationStatus: string } | null; lastMessageAt: string | null; windowOpen: boolean; unreadCount: number; pendingReply: boolean; lastMessage: { body: string | null; direction: string; createdAt: string } | null };
type OfficialMessage = { id: string; direction: string; kind: string; body: string | null; status: string; createdAt: string; mediaMimeType?: string | null };
type ApprovedTemplate = { key: string; name: string; language: string; purpose: string; parameters: string[] };
type Customer = { id: string; name: string; phone: string; originNumber: 'ONE' | 'TWO' | 'UNKNOWN'; channel: 'MANUAL' | 'OFFICIAL'; migrationStatus: string; dueDate: string; amount: number | string | null };
const input = 'w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500';

export const OfficialInbox: React.FC<{ initialCustomerId?: string }> = ({ initialCustomerId }) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<OfficialMessage[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [templates, setTemplates] = useState<ApprovedTemplate[]>([]);
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSendRef = useRef<{ signature: string; requestId: string } | null>(null);
  const pendingUploadRef = useRef<{ signature: string; mediaId: string } | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [parameters, setParameters] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const chosenTemplate = templates.find((item) => item.name === selectedTemplate) || null;
  const canFreeText = Boolean(selected?.windowOpen);

  const loadConversations = async (filters: { search?: string; unreadOnly?: boolean; pendingOnly?: boolean } = {}) => {
    const response = await api.get('/official/conversations', { params: {
      search: (filters.search ?? search) || undefined,
      unread: (filters.unreadOnly ?? unreadOnly) ? 'true' : undefined,
      pending: (filters.pendingOnly ?? pendingOnly) ? 'true' : undefined,
      limit: 50
    } });
    setConversations(response.data.conversations || []);
    if (selected) setSelected((response.data.conversations || []).find((item: Conversation) => item.id === selected.id) || selected);
  };
  const loadTemplates = async () => {
    try { const response = await api.get('/official/templates'); setTemplates(response.data.templates || []); }
    catch { setTemplates([]); }
  };
  useEffect(() => { void Promise.all([loadConversations(), loadTemplates()]).catch(() => setError('Não foi possível carregar as conversas.')); }, []);
  useEffect(() => { if (chosenTemplate) setParameters(chosenTemplate.parameters.map(() => '')); else setParameters([]); }, [selectedTemplate]);

  const openConversation = async (item: Conversation) => {
    setBusy('open'); setError('');
    try {
      const [messageResponse] = await Promise.all([
        api.get(`/official/conversations/${item.id}/messages`, { params: { limit: 100 } }),
        api.patch(`/official/conversations/${item.id}/read`, {})
      ]);
      setSelected(item); setMessages(messageResponse.data.messages || []); await loadConversations();
    } catch { setError('Não foi possível abrir esta conversa.'); }
    finally { setBusy(''); }
  };

  const searchCustomers = async () => {
    setBusy('customers'); setError('');
    try {
      const response = await api.get('/customers', { params: { search: customerSearch || undefined, limit: 30, page: 1 } });
      setCustomers(response.data.customers || []);
    } catch { setError('Não foi possível buscar os contatos.'); }
    finally { setBusy(''); }
  };
  useEffect(() => { void searchCustomers(); }, []);
  useEffect(() => {
    if (!initialCustomerId) return;
    const customer = customers.find((item) => item.id === initialCustomerId);
    if (customer && selected?.customer?.id !== customer.id) void startChat(customer);
  }, [initialCustomerId, customers]);

  const startChat = async (customer: Customer) => {
    setBusy(customer.id); setError('');
    try {
      const response = await api.post('/official/conversations', { customerId: customer.id });
      await loadConversations();
      await openConversation(response.data.conversation);
    } catch (err: any) { setError(err.response?.data?.error || 'Não foi possível abrir esta conversa.'); }
    finally { setBusy(''); }
  };

  const migrateCustomer = async (customer: Customer) => {
    setBusy(customer.id); setError(''); setNotice('');
    try {
      await api.post(`/customers/${customer.id}/migrate`, {});
      setNotice('Apresentação enviada pelo número 1. O canal só muda após a confirmação de entrega da Meta.');
      await Promise.all([searchCustomers(), loadConversations()]);
    } catch (err: any) { setError(err.response?.data?.error || 'A migração não foi iniciada. Confira se o modelo de apresentação está aprovado.'); }
    finally { setBusy(''); }
  };

  const send = async () => {
    if (!selected) return;
    if (attachment && !canFreeText) { setError('Anexos só podem ser enviados dentro da janela de atendimento de 24 horas.'); return; }
    if (canFreeText && !draft.trim() && !attachment) return;
    if (!canFreeText && (!chosenTemplate || parameters.some((item) => !item.trim()))) { setError('Escolha um modelo aprovado e preencha todos os campos.'); return; }
    setBusy('send'); setError('');
    try {
      const signature = attachment
        ? `MEDIA:${attachment.name}:${attachment.size}:${attachment.lastModified}:${draft.trim()}`
        : canFreeText ? `TEXT:${draft.trim()}` : `TEMPLATE:${chosenTemplate!.name}:${parameters.join('\u001f')}`;
      const requestId = pendingSendRef.current?.signature === signature
        ? pendingSendRef.current.requestId
        : crypto.randomUUID();
      pendingSendRef.current = { signature, requestId };
      let payload: Record<string, unknown>;
      if (attachment) {
        let mediaId = pendingUploadRef.current?.signature === signature ? pendingUploadRef.current.mediaId : '';
        if (!mediaId) {
          const form = new FormData();
          form.append('file', attachment);
          const uploaded = await api.post('/official/media', form, { headers: { 'Content-Type': 'multipart/form-data' } });
          mediaId = uploaded.data.mediaId;
          pendingUploadRef.current = { signature, mediaId };
        }
        payload = { kind: 'MEDIA', clientRequestId: requestId, mediaId, caption: draft.trim() || undefined };
      } else if (canFreeText) {
        payload = { kind: 'TEXT', clientRequestId: requestId, text: draft.trim() };
      } else {
        payload = { kind: 'TEMPLATE', clientRequestId: requestId, templateName: chosenTemplate!.name, parameters };
      }
      const response = await api.post(`/official/conversations/${selected.id}/messages`, payload);
      setMessages((prev) => [...prev, response.data.message]); setDraft(''); setSelectedTemplate(''); setAttachment(null);
      pendingSendRef.current = null; pendingUploadRef.current = null;
      await loadConversations();
    } catch (err: any) { setError(err.response?.data?.error || 'Mensagem não enviada. Confira a conexão e tente novamente.'); }
    finally { setBusy(''); }
  };

  const selectAttachment = (file: File | undefined) => {
    if (!file) return;
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/aac', 'audio/amr', 'audio/mpeg', 'audio/ogg', 'application/pdf', 'text/plain']);
    if (!allowed.has(file.type)) { setError('Este tipo de arquivo não pode ser enviado.'); return; }
    if (file.size <= 0 || file.size > 8 * 1024 * 1024) { setError('O arquivo precisa ter entre 1 byte e 8 MiB.'); return; }
    setError(''); setAttachment(file); pendingSendRef.current = null; pendingUploadRef.current = null;
  };

  const contactLabel = useMemo(() => (item: Conversation) => item.customer?.name || item.phone, []);

  return <div className="mx-auto max-w-7xl space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-900">Conversas do número oficial</h2><p className="text-sm text-slate-500">Aqui responde uma pessoa. O sistema não envia respostas automáticas.</p></div><button onClick={() => void loadConversations()} className="inline-flex items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm font-semibold text-slate-700"><RefreshCw className="h-4 w-4" />Atualizar</button></div>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</div>}
    <div className="grid min-h-[620px] gap-4 xl:grid-cols-[300px_minmax(0,1fr)_310px]">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-3">
          <label className="relative block"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input className={`${input} pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void loadConversations({ search: e.currentTarget.value })} placeholder="Buscar conversa" /></label>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600">
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={unreadOnly} onChange={(e) => { const value = e.target.checked; setUnreadOnly(value); void loadConversations({ unreadOnly: value }); }} />Não lidas</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={pendingOnly} onChange={(e) => { const value = e.target.checked; setPendingOnly(value); void loadConversations({ pendingOnly: value }); }} />Aguardando resposta</label>
          </div>
        </div>
        <div className="max-h-[560px] overflow-auto">{conversations.map((item) => <button key={item.id} onClick={() => void openConversation(item)} className={`w-full border-b border-slate-100 p-3 text-left hover:bg-slate-50 ${selected?.id === item.id ? 'bg-emerald-50' : ''}`}><div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-bold text-slate-800">{contactLabel(item)}</span>{item.unreadCount > 0 && <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">{item.unreadCount}</span>}</div><p className="mt-1 truncate text-xs text-slate-500">{item.lastMessage?.body || (item.lastMessage?.direction === 'INBOUND' ? 'Mensagem recebida' : 'Conversa iniciada')}</p><span className="mt-1 block text-[10px] text-slate-400">{!item.customer ? 'Contato sem cadastro' : item.customer.originNumber === 'TWO' ? 'Origem: número 2 · manual' : item.customer.originNumber === 'ONE' ? 'Origem: número 1' : 'Origem a confirmar'}</span></button>)}{!conversations.length && <p className="p-5 text-center text-sm text-slate-400">Nenhuma conversa encontrada.</p>}</div>
      </section>
      <section className="flex min-h-[620px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {selected ? <>
          <header className="flex items-center justify-between border-b border-slate-100 p-4"><div><h3 className="font-bold text-slate-900">{contactLabel(selected)}</h3><p className="text-xs text-slate-500">{selected.phone} · janela de 24h {canFreeText ? 'aberta' : 'encerrada'}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${canFreeText ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{canFreeText ? 'Texto permitido' : 'Use modelo aprovado'}</span></header>
          <div className="flex-1 space-y-3 overflow-auto bg-slate-50 p-4">{messages.map((message) => <div key={message.id} className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${message.direction === 'OUTBOUND' ? 'ml-auto bg-emerald-100 text-emerald-950' : 'bg-white text-slate-800 shadow-sm'}`}><p className="whitespace-pre-wrap break-words">{message.body || (message.kind === 'MEDIA' ? `Mídia recebida${message.mediaMimeType ? ` (${message.mediaMimeType})` : ''}` : 'Modelo de mensagem')}</p><span className="mt-1 block text-right text-[10px] text-slate-500">{new Date(message.createdAt).toLocaleString('pt-BR')} · {message.status}</span></div>)}{!messages.length && <p className="py-10 text-center text-sm text-slate-400">Nenhuma mensagem nesta conversa.</p>}</div>
          <footer className="space-y-2 border-t border-slate-100 p-3">
            {canFreeText ? <>
              <textarea className={`${input} min-h-24 resize-y`} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Escreva uma resposta humana…" />
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fileInputRef} type="file" className="hidden" accept="image/jpeg,image/png,image/webp,video/mp4,audio/aac,audio/amr,audio/mpeg,audio/ogg,application/pdf,text/plain" onChange={(e) => { selectAttachment(e.target.files?.[0]); e.currentTarget.value = ''; }} />
                <button type="button" disabled={!!busy} onClick={() => fileInputRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"><Paperclip className="h-4 w-4" />Anexar arquivo</button>
                {attachment && <span className="inline-flex max-w-full items-center gap-2 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-700"><span className="max-w-60 truncate">{attachment.name} · {(attachment.size / 1024 / 1024).toFixed(2)} MiB</span><button type="button" aria-label="Remover anexo" onClick={() => { setAttachment(null); pendingSendRef.current = null; pendingUploadRef.current = null; }}><X className="h-4 w-4" /></button></span>}
                <span className="text-[10px] text-slate-500">Até 8 MiB · imagem, vídeo, áudio, PDF ou texto</span>
              </div>
            </> : <><select className={input} value={selectedTemplate} onChange={(e) => setSelectedTemplate(e.target.value)}><option value="">Escolha um modelo de utilidade aprovado</option>{templates.map((item) => <option key={item.key} value={item.name}>{item.name} ({item.language})</option>)}</select>{chosenTemplate?.parameters.map((name, index) => <input key={`${chosenTemplate.key}-${name}-${index}`} className={input} value={parameters[index] || ''} onChange={(e) => setParameters((prev) => prev.map((value, i) => i === index ? e.target.value : value))} placeholder={name} />)}</>}
            <div className="flex items-center justify-between gap-2"><span className="text-[11px] text-slate-500">Envio pelo número oficial · resposta nunca é automática</span><button onClick={() => void send()} disabled={!!busy || (canFreeText ? !draft.trim() && !attachment : !chosenTemplate)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Enviar</button></div>
          </footer>
        </> : <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-slate-400"><MessageCircle className="h-10 w-10" /><p className="text-sm">Selecione uma conversa ou encontre um contato ao lado.</p></div>}
      </section>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-4"><h3 className="font-bold text-slate-900">Contatos dos dois números</h3><p className="mt-1 text-xs text-slate-500">Abrir conversa não envia mensagem. Contatos do número 2 permanecem manuais até migração.</p></div>
        <form onSubmit={(e) => { e.preventDefault(); void searchCustomers(); }} className="flex gap-2 border-b border-slate-100 p-3"><input className={input} value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder="Nome ou telefone" /><button className="rounded-xl bg-slate-900 px-3 text-white" aria-label="Buscar"><Search className="h-4 w-4" /></button></form>
        <div className="max-h-[470px] overflow-auto">{customers.map((customer) => <article key={customer.id} className="border-b border-slate-100 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-bold text-slate-800">{customer.name}</p><p className="text-xs text-slate-500">{customer.phone}</p><p className="mt-1 text-[10px] text-slate-500">Origem {customer.originNumber === 'ONE' ? '1' : customer.originNumber === 'TWO' ? '2' : 'a confirmar'} · {customer.channel === 'OFFICIAL' ? 'oficial' : 'manual'}</p></div>{customer.originNumber === 'TWO' && customer.channel === 'MANUAL' ? <button disabled={!!busy || customer.migrationStatus === 'PENDING' || customer.migrationStatus === 'FAILED'} title="Enviar modelo individual de apresentação pelo número 1" onClick={() => void migrateCustomer(customer)} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 px-2 py-2 text-[10px] font-bold text-blue-700 disabled:opacity-50">{busy === customer.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}{customer.migrationStatus === 'PENDING' ? 'Aguardando' : customer.migrationStatus === 'FAILED' ? 'Falhou' : 'Migrar'}</button> : customer.originNumber === 'UNKNOWN' ? <span className="text-[10px] text-amber-700">Revisar origem</span> : <button disabled={!!busy} title="Abrir conversa sem enviar mensagem" onClick={() => void startChat(customer)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50">{busy === customer.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}</button>}</div></article>)}{!customers.length && <p className="p-5 text-center text-xs text-slate-400">Nenhum contato encontrado.</p>}</div>
      </section>
    </div>
  </div>;
};

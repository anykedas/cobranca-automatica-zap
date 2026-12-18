import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Link2, Loader2, RefreshCw, Save, ShieldCheck, TestTube2 } from 'lucide-react';
import api from '../services/api.js';

type Mode = 'OFF' | 'SIMULATION' | 'ACTIVE';
type Template = { name: string; language: string; approved?: boolean; category?: string | null; status?: string; purpose?: string; parameters?: string[] };
type MetaConfig = {
  account: { phoneNumberId: string | null; wabaId: string | null; displayNumber: string | null; alias: string; active: boolean };
  version: number; mode: Mode; templates: Record<string, Template>;
  testedVersion: number | null; testedAt: string | null; webhookVerifiedAt: string | null;
  webhookUrl: string | null; transport: 'mock' | 'live'; policyEligible: boolean;
  secrets: Record<string, { configured: boolean; masked: string | null; unavailable?: boolean }>;
};
const keys = ['lembrete_vencimento', 'aviso_vencido', 'retomada_contato', 'aviso_novo_numero'] as const;
const titles: Record<(typeof keys)[number], string> = {
  lembrete_vencimento: 'Lembrete de vencimento (D-1)', aviso_vencido: 'Aviso após vencimento (D+1)',
  retomada_contato: 'Retomada manual', aviso_novo_numero: 'Apresentação do número oficial'
};
const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100';
const labelClass = 'mb-1 block text-xs font-semibold text-slate-600';

export const MetaIntegration: React.FC = () => {
  const [config, setConfig] = useState<MetaConfig | null>(null);
  const [fields, setFields] = useState({ phoneNumberId: '', wabaId: '', displayNumber: '', alias: 'Número oficial', accessToken: '', appSecret: '' });
  const [templates, setTemplates] = useState<Record<string, Template>>({});
  const [generated, setGenerated] = useState<{ token: string; webhookUrl: string | null } | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ text: string; good: boolean } | null>(null);

  const load = async () => {
    setBusy('load');
    try {
      const response = await api.get<MetaConfig>('/admin/meta');
      const value = response.data;
      setConfig(value);
      setTemplates(value.templates || {});
      setFields({ phoneNumberId: value.account.phoneNumberId || '', wabaId: value.account.wabaId || '', displayNumber: value.account.displayNumber || '', alias: value.account.alias || 'Número oficial', accessToken: '', appSecret: '' });
    } catch (error: any) { setNotice({ text: error.response?.data?.error || 'Não foi possível carregar a integração Meta.', good: false }); }
    finally { setBusy(''); }
  };
  useEffect(() => { void load(); }, []);

  const save = async () => {
    if (!fields.phoneNumberId.trim() || !fields.wabaId.trim()) { setNotice({ text: 'Informe o ID do número e o ID da WABA.', good: false }); return; }
    setBusy('save'); setNotice(null);
    try {
      const payload: Record<string, unknown> = { phoneNumberId: fields.phoneNumberId.trim(), wabaId: fields.wabaId.trim(), displayNumber: fields.displayNumber || null, alias: fields.alias, templates };
      if (fields.accessToken.trim()) payload.accessToken = fields.accessToken.trim();
      if (fields.appSecret.trim()) payload.appSecret = fields.appSecret.trim();
      await api.put('/admin/meta', payload);
      setFields((prev) => ({ ...prev, accessToken: '', appSecret: '' }));
      setNotice({ text: 'Configuração salva. Os segredos foram guardados cifrados e não serão exibidos novamente.', good: true });
      await load();
    } catch (error: any) { setNotice({ text: error.response?.data?.error || 'Não foi possível salvar a configuração.', good: false }); }
    finally { setBusy(''); }
  };

  const test = async () => {
    if (config && (fields.phoneNumberId.trim() !== (config.account.phoneNumberId || '')
      || fields.wabaId.trim() !== (config.account.wabaId || '')
      || (fields.displayNumber.trim() || '') !== (config.account.displayNumber || '')
      || fields.alias.trim() !== (config.account.alias || '')
      || Boolean(fields.accessToken.trim()) || Boolean(fields.appSecret.trim())
      || keys.some((key) => (templates[key]?.name || key) !== (config.templates[key]?.name || key)
        || (templates[key]?.language || 'pt_BR') !== (config.templates[key]?.language || 'pt_BR')))) {
      setNotice({ text: 'Salve primeiro as alterações. Depois, teste a configuração armazenada no servidor.', good: false });
      return;
    }
    setBusy('test'); setNotice(null);
    try {
      const response = await api.post('/admin/meta/test');
      setNotice({ text: response.data.message || (response.data.simulated ? 'Teste feito em simulação; os dados ainda não foram validados na Meta.' : 'Conexão validada sem enviar mensagem.'), good: !response.data.simulated && response.data.ok });
      await load();
    } catch (error: any) { setNotice({ text: error.response?.data?.error || 'A Meta não validou os dados. Confira token e IDs.', good: false }); }
    finally { setBusy(''); }
  };

  const generateToken = async () => {
    setBusy('token'); setNotice(null);
    try {
      const response = await api.post('/admin/meta/verify-token');
      setGenerated({ token: response.data.token, webhookUrl: response.data.webhookUrl });
      setNotice({ text: 'Token gerado e salvo cifrado. Copie agora e cole na configuração de Webhooks da Meta.', good: true });
      await load();
    } catch (error: any) { setNotice({ text: error.response?.data?.error || 'Não foi possível gerar o token do webhook.', good: false }); }
    finally { setBusy(''); }
  };

  const changeMode = async (mode: Mode) => {
    setBusy(`mode-${mode}`); setNotice(null);
    try {
      await api.patch('/admin/meta/mode', { mode });
      setNotice({ text: mode === 'ACTIVE' ? 'Envio ativo liberado.' : mode === 'OFF' ? 'Envio automático desligado.' : 'Modo de simulação ativado. Nenhuma mensagem automática será enviada.', good: true });
      await load();
    } catch (error: any) { setNotice({ text: error.response?.data?.error || 'O modo não foi alterado.', good: false }); }
    finally { setBusy(''); }
  };

  const copy = async (value: string, label: string) => {
    try { await navigator.clipboard.writeText(value); setNotice({ text: `${label} copiado.`, good: true }); }
    catch { setNotice({ text: `Não foi possível copiar ${label.toLowerCase()}. Selecione e copie manualmente.`, good: false }); }
  };
  const updateTemplate = (key: string, field: 'name' | 'language', value: string) => setTemplates((prev) => ({ ...prev, [key]: { ...(prev[key] || { name: key, language: 'pt_BR' }), [field]: value } }));
  const status = !config ? 'Carregando' : config.account.active ? 'Número conectado' : config.testedAt ? 'Conexão testada; número inativo' : 'Ainda não testada';

  return <div className="mx-auto max-w-5xl space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-bold text-slate-900">Integração oficial da Meta</h2><p className="mt-1 text-sm text-slate-500">Configure o número 1. Os dados secretos ficam cifrados no servidor.</p></div>
        <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${config?.account.active ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-current" />{status}</span>
      </div>
      {notice && <div role="status" className={`mt-4 rounded-xl border px-4 py-3 text-sm ${notice.good ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>{notice.text}</div>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label><span className={labelClass}>Token de acesso da API</span><input className={inputClass} type="password" autoComplete="new-password" value={fields.accessToken} onChange={(e) => setFields({ ...fields, accessToken: e.target.value })} placeholder={config?.secrets.accessToken?.configured ? `Salvo: ${config.secrets.accessToken.masked} · deixe vazio para manter` : 'Cole o token de acesso'} /></label>
        <label><span className={labelClass}>Segredo do aplicativo (App Secret)</span><input className={inputClass} type="password" autoComplete="new-password" value={fields.appSecret} onChange={(e) => setFields({ ...fields, appSecret: e.target.value })} placeholder={config?.secrets.appSecret?.configured ? `Salvo: ${config.secrets.appSecret.masked} · deixe vazio para manter` : 'Cole o App Secret'} /></label>
        <label><span className={labelClass}>ID do número de telefone (phone number ID)</span><input className={inputClass} value={fields.phoneNumberId} onChange={(e) => setFields({ ...fields, phoneNumberId: e.target.value })} autoComplete="off" /></label>
        <label><span className={labelClass}>ID da conta WhatsApp Business (WABA ID)</span><input className={inputClass} value={fields.wabaId} onChange={(e) => setFields({ ...fields, wabaId: e.target.value })} autoComplete="off" /></label>
        <label><span className={labelClass}>Número exibido (opcional)</span><input className={inputClass} value={fields.displayNumber} onChange={(e) => setFields({ ...fields, displayNumber: e.target.value })} placeholder="Será confirmado no teste" /></label>
        <label><span className={labelClass}>Apelido</span><input className={inputClass} value={fields.alias} onChange={(e) => setFields({ ...fields, alias: e.target.value })} /></label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={save} disabled={!!busy} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"><Save className="h-4 w-4" />{busy === 'save' ? 'Salvando…' : 'Salvar dados'}</button>
        <button onClick={test} disabled={!!busy} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"><TestTube2 className="h-4 w-4" />{busy === 'test' ? 'Testando…' : 'Testar conexão'}</button>
        <button onClick={() => void load()} disabled={!!busy} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"><RefreshCw className="h-4 w-4" />Atualizar status</button>
      </div>
      <p className="mt-2 text-xs text-slate-500">Para testar dados novos: salve primeiro; o teste valida o que está guardado no servidor e não envia mensagens.</p>
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-600" /><h3 className="font-bold text-slate-900">Webhook de entrada</h3></div>
      <p className="mt-1 text-sm text-slate-500">Gere o token e copie a URL e o token para Webhooks → WhatsApp Business Account → messages na Meta.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
        <div><span className={labelClass}>URL do webhook</span><div className="flex gap-2"><input readOnly className={`${inputClass} min-w-0 bg-slate-50`} value={config?.webhookUrl || 'Configure PUBLIC_BASE_URL no servidor para formar a URL pública'} /><button disabled={!config?.webhookUrl} onClick={() => config?.webhookUrl && void copy(config.webhookUrl, 'URL')} className="rounded-xl border px-3 text-slate-600 disabled:opacity-40" aria-label="Copiar URL"><Copy className="h-4 w-4" /></button></div></div>
        <div className="flex items-end"><button onClick={generateToken} disabled={!!busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60 sm:w-auto"><Link2 className="h-4 w-4" />Gerar token de verificação</button></div>
      </div>
      {generated && <div className="mt-3 grid gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:grid-cols-2"><div><span className="text-xs font-bold text-amber-900">Token mostrado uma única vez</span><div className="mt-1 flex gap-2"><input readOnly className={`${inputClass} bg-white font-mono`} value={generated.token} /><button onClick={() => void copy(generated.token, 'Token')} className="rounded-xl border bg-white px-3"><Copy className="h-4 w-4" /></button></div></div><p className="self-center text-xs text-amber-900">Copie agora. O token completo não será exibido novamente.</p></div>}
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600"><span>Token salvo: {config?.secrets.verifyToken?.configured ? config.secrets.verifyToken.masked : 'não gerado'}</span><span>Webhook validado: {config?.webhookVerifiedAt ? new Date(config.webhookVerifiedAt).toLocaleString('pt-BR') : 'aguardando desafio da Meta'}</span></div>
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h3 className="font-bold text-slate-900">Nomes e idioma dos modelos</h3><p className="mt-1 text-sm text-slate-500">O teste consulta a Meta e confirma aprovação e categoria de utilidade. O painel não cria nem aprova modelos.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">{keys.map((key) => <div key={key} className="rounded-xl border border-slate-200 p-4"><div className="mb-3 flex items-center justify-between gap-2"><span className="text-sm font-bold text-slate-800">{titles[key]}</span><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${templates[key]?.approved ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{templates[key]?.status || 'NÃO TESTADO'}</span></div><div className="grid grid-cols-[1fr_100px] gap-2"><label><span className={labelClass}>Nome exato</span><input className={inputClass} value={templates[key]?.name || key} onChange={(e) => updateTemplate(key, 'name', e.target.value)} /></label><label><span className={labelClass}>Idioma</span><input className={inputClass} value={templates[key]?.language || 'pt_BR'} onChange={(e) => updateTemplate(key, 'language', e.target.value)} /></label></div></div>)}</div>
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold text-slate-900">Modo de envio</h3><p className="mt-1 text-sm text-slate-500">Mock atual: {config?.transport || '…'} · Elegibilidade externa: {config?.policyEligible ? 'confirmada' : 'não confirmada'}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{config?.mode || '…'}</span></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">{([['OFF', 'Desligado', 'Bloqueia envios automáticos.'], ['SIMULATION', 'Simulação', 'Mostra candidatos; não envia.'], ['ACTIVE', 'Ativo', 'Somente com todas as validações concluídas.']] as const).map(([mode, title, description]) => <button key={mode} onClick={() => void changeMode(mode)} disabled={!!busy || config?.mode === mode} className={`rounded-xl border p-4 text-left disabled:cursor-default disabled:opacity-70 ${config?.mode === mode ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200 hover:border-slate-400'}`}><span className="block text-sm font-bold text-slate-900">{title}</span><span className="mt-1 block text-xs text-slate-500">{description}</span></button>)}</div>
      {!config?.policyEligible && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Envio ativo permanece bloqueado: a elegibilidade deste uso precisa ser confirmada oficialmente.</p>}
      {config?.testedAt && <p className="mt-3 text-xs text-slate-500">Último teste: {new Date(config.testedAt).toLocaleString('pt-BR')} · versão da configuração {config.testedVersion ?? 'desatualizada'}.</p>}
    </section>
  </div>;
};

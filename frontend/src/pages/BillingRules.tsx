import React, { useEffect, useState } from 'react';
import { Save, MessageSquare, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import api from '../services/api.js';

const defaults: Record<string, string> = {
  DEFAULT_MESSAGE_BEFORE: 'Olá {nome}! Passando para lembrar que seu pagamento de R$ {valor} vence em {vencimento}.',
  DEFAULT_MESSAGE_DUE: 'Olá {nome}! Seu pagamento de R$ {valor} vence hoje ({vencimento}).',
  DEFAULT_MESSAGE_AFTER: 'Olá {nome}! Identificamos que o pagamento de R$ {valor}, com vencimento em {vencimento}, continua em aberto. Se já pagou, desconsidere.',
  PIX_KEY: '',
  COMPANY_NAME: '',
  PAYMENT_LINK: ''
};

const variables = ['{nome}', '{primeiro_nome}', '{telefone}', '{vencimento}', '{valor}', '{dias_atraso}', '{chave_pix}', '{empresa}', '{link_pagamento}'];

export const BillingRules: React.FC = () => {
  const [settings, setSettings] = useState(defaults);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    api.get('/settings')
      .then((res) => {
        const values: Record<string, string> = { ...defaults };
        res.data.settings.forEach((item: { key: string; value: string }) => {
          if (item.key in defaults) values[item.key] = item.value;
        });
        setSettings(values);
      })
      .catch(() => setFeedback({ type: 'error', message: 'Não foi possível carregar os modelos.' }))
      .finally(() => setIsLoading(false));
  }, []);

  const update = (key: string, value: string) => setSettings((current) => ({ ...current, [key]: value }));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      await api.put('/settings', settings);
      setFeedback({ type: 'success', message: 'Modelos e dados de pagamento salvos.' });
    } catch (error: any) {
      setFeedback({ type: 'error', message: error.response?.data?.error || 'Falha ao salvar os modelos.' });
    } finally {
      setIsSaving(false);
    }
  };

  const insertVariable = (key: string, variable: string) => update(key, settings[key] + variable);

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Carregando modelos...</div>;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
        <div className="flex items-center gap-2 font-bold"><MessageSquare className="w-4 h-4" /> Contato sempre manual</div>
        <p className="mt-1 text-xs">Estes modelos apenas preparam a mensagem para o WhatsApp. O sistema não envia, agenda ou dispara mensagens.</p>
      </div>

      {feedback && (
        <div className={`p-3 rounded-xl border text-sm flex items-center gap-2 ${feedback.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {feedback.message}
        </div>
      )}

      <form onSubmit={save} className="space-y-6">
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-800">Modelos de mensagens</h3>
            <p className="text-xs text-slate-500 mt-1">O modelo é escolhido conforme a situação do vencimento. Você poderá revisar e editar antes de abrir o WhatsApp.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {variables.map((variable) => (
              <span key={variable} className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-mono">{variable}</span>
            ))}
          </div>
          {[
            ['DEFAULT_MESSAGE_BEFORE', 'Lembrete antes do vencimento'],
            ['DEFAULT_MESSAGE_DUE', 'Lembrete no dia do vencimento'],
            ['DEFAULT_MESSAGE_AFTER', 'Aviso de pagamento em atraso']
          ].map(([key, label]) => (
            <div key={key} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-slate-700">{label}</label>
                <div className="flex flex-wrap gap-1">
                  {variables.map((variable) => (
                    <button key={variable} type="button" onClick={() => insertVariable(key, variable)} className="px-2 py-1 bg-slate-50 hover:bg-emerald-50 border border-slate-200 rounded text-[10px] font-mono text-slate-600">{variable}</button>
                  ))}
                </div>
              </div>
              <textarea rows={4} value={settings[key]} onChange={(event) => update(key, event.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          ))}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-800">Dados para incluir nas mensagens</h3>
            <p className="text-xs text-slate-500 mt-1">Usados quando os modelos contêm as variáveis correspondentes.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="text-xs font-semibold text-slate-700 space-y-1">
              Nome da empresa
              <input value={settings.COMPANY_NAME} onChange={(e) => update('COMPANY_NAME', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold text-slate-700 space-y-1">
              Chave PIX
              <input value={settings.PIX_KEY} onChange={(e) => update('PIX_KEY', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold text-slate-700 space-y-1">
              Link de pagamento
              <input value={settings.PAYMENT_LINK} onChange={(e) => update('PAYMENT_LINK', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-normal" />
            </label>
          </div>
        </section>

        <div className="flex justify-end">
          <button type="submit" disabled={isSaving} className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold disabled:opacity-60">
            <Save className="w-4 h-4" />
            {isSaving ? 'Salvando...' : 'Salvar modelos'}
          </button>
        </div>
      </form>
    </div>
  );
};
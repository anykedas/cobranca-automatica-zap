import React, { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { apiRequest } from '../api';

const defaults = {
  DEFAULT_MESSAGE_BEFORE: 'Olá {nome}! Passando para lembrar que seu pagamento de R$ {valor} vence em {vencimento}.',
  DEFAULT_MESSAGE_DUE: 'Olá {nome}! Seu pagamento de R$ {valor} vence hoje ({vencimento}).',
  DEFAULT_MESSAGE_AFTER: 'Olá {nome}! Identificamos que o pagamento de R$ {valor}, com vencimento em {vencimento}, continua em aberto. Se já pagou, desconsidere.',
  PIX_KEY: '', COMPANY_NAME: '', PAYMENT_LINK: '',
  CONTACT_CENTER_MESSAGE: 'Olá {nome}! Tudo bem?\n\nEstou entrando em contato para informar que meu número anterior foi bloqueado e, por isso, estou utilizando este novo número para continuar nosso atendimento.\n\nA partir de agora, este será meu número de contato. Peço, por gentileza, que salve este número na sua agenda para facilitar nossas próximas conversas.\n\nQualquer dúvida ou necessidade, pode falar comigo por aqui.\n\nObrigado pela compreensão!'
};
const labels: Record<keyof typeof defaults, string> = {
  DEFAULT_MESSAGE_BEFORE: 'Mensagem padrão D-1', DEFAULT_MESSAGE_DUE: 'Mensagem de vencimento no dia',
  DEFAULT_MESSAGE_AFTER: 'Mensagem padrão D+1', PIX_KEY: 'Chave PIX', COMPANY_NAME: 'Nome da empresa', PAYMENT_LINK: 'Link de pagamento', CONTACT_CENTER_MESSAGE: 'Mensagem da Central de Contatos'
};
const inputStyle = { minHeight: 42, borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, color: '#0f172a', backgroundColor: 'white' as const, marginTop: 6 };

export function BillingSettings() {
  const [values, setValues] = useState(defaults);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => { void apiRequest<{ settings: { key: string; value: string }[] }>('/settings').then((result) => {
    const next = { ...defaults }; for (const item of result.settings || []) if (item.key in next) next[item.key as keyof typeof defaults] = item.value; setValues(next);
  }).catch((error: any) => setFeedback(error.message || 'Não foi possível carregar as configurações.')); }, []);
  const save = async () => {
    setBusy(true); setFeedback('');
    try { await apiRequest('/settings', { method: 'PUT', body: JSON.stringify(values) }); setFeedback('Modelos e dados de pagamento salvos no servidor.'); }
    catch (error: any) { setFeedback(error.message || 'Não foi possível salvar os modelos.'); }
    finally { setBusy(false); }
  };
  return <View style={{ borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: 'white', padding: 13, gap: 4 }}>
    <Text style={{ color: '#0f172a', fontWeight: '800', fontSize: 14 }}>Cobranças manuais e pagamento</Text>
    <Text style={{ color: '#64748b', fontSize: 10 }}>Variáveis: {'{nome}'}, {'{primeiro_nome}'}, {'{telefone}'}, {'{vencimento}'}, {'{valor}'}, {'{dias_atraso}'}, {'{chave_pix}'}, {'{empresa}'}, {'{link_pagamento}'}.</Text>
    {(Object.keys(labels) as (keyof typeof defaults)[]).map((key) => <View key={key}><Text style={{ color: '#334155', fontSize: 11, fontWeight: '700', marginTop: 7 }}>{labels[key]}</Text><TextInput value={values[key]} onChangeText={(value) => setValues((current) => ({ ...current, [key]: value }))} multiline={key.startsWith('DEFAULT_MESSAGE') || key === 'CONTACT_CENTER_MESSAGE'} style={[inputStyle, key.startsWith('DEFAULT_MESSAGE') || key === 'CONTACT_CENTER_MESSAGE' ? { minHeight: 90, textAlignVertical: 'top' } : null]} /></View>)}
    <Pressable disabled={busy} onPress={() => void save()} style={{ alignSelf: 'flex-start', padding: 10, marginTop: 6, backgroundColor: '#059669', borderRadius: 10 }}><Text style={{ color: 'white', fontWeight: '800', fontSize: 11 }}>{busy ? 'Salvando…' : 'Salvar modelos'}</Text></Pressable>
    {feedback ? <Text style={{ color: feedback.includes('não foi') ? '#be123c' : '#047857', fontSize: 11 }}>{feedback}</Text> : null}
  </View>;
}

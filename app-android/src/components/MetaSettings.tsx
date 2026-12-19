import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { apiRequest } from '../api';

type Mode = 'OFF' | 'SIMULATION' | 'ACTIVE';
type Template = { name: string; language: string; approved?: boolean; status?: string; category?: string | null };
type MetaConfig = {
  account: { phoneNumberId: string | null; wabaId: string | null; displayNumber: string | null; alias: string; active: boolean };
  version: number; mode: Mode; templates: Record<string, Template>; testedAt: string | null; webhookVerifiedAt: string | null;
  webhookUrl: string | null; transport: string; policyEligible: boolean;
  secrets: Record<string, { configured: boolean; masked: string | null }>;
};
const templateKeys = [
  ['lembrete_vencimento', 'Lembrete D-1'], ['aviso_vencido', 'Aviso D+1'],
  ['retomada_contato', 'Retomada manual'], ['aviso_novo_numero', 'Apresentação do Chip 1']
] as const;
const fieldStyle = { minHeight: 42, borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, color: '#0f172a', backgroundColor: 'white' as const, marginTop: 6 };
const labelStyle = { color: '#334155', fontSize: 11, fontWeight: '700' as const, marginTop: 7 };
const cardStyle = { borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: 'white' as const, padding: 13, gap: 5 };

export function MetaSettings(props: { role: string; onNotice: (message: string) => void }) {
  const [config, setConfig] = useState<MetaConfig | null>(null);
  const [fields, setFields] = useState({ phoneNumberId: '', wabaId: '', displayNumber: '', alias: 'Número oficial', accessToken: '', appSecret: '' });
  const [templates, setTemplates] = useState<Record<string, Template>>({});
  const [operations, setOperations] = useState<{ dispatches: any[]; simulations: any[]; audit: any[] }>({ dispatches: [], simulations: [], audit: [] });
  const [generatedToken, setGeneratedToken] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setBusy('load');
    try {
      const [value, dispatchData, simulationData, auditData] = await Promise.all([
        apiRequest<MetaConfig>('/admin/meta'),
        apiRequest<{ dispatches: any[] }>('/admin/meta/dispatches?limit=100'),
        apiRequest<{ simulations: any[] }>('/admin/meta/simulations?limit=100'),
        apiRequest<{ audit: any[] }>('/admin/meta/audit?limit=50')
      ]);
      setConfig(value); setTemplates(value.templates || {});
      setOperations({ dispatches: dispatchData.dispatches || [], simulations: simulationData.simulations || [], audit: auditData.audit || [] });
      setFields({ phoneNumberId: value.account.phoneNumberId || '', wabaId: value.account.wabaId || '', displayNumber: value.account.displayNumber || '', alias: value.account.alias || 'Número oficial', accessToken: '', appSecret: '' });
    } catch (error: any) { setNotice(error.message || 'Não foi possível carregar Meta/API.'); }
    finally { setBusy(''); }
  }, []);
  useEffect(() => {
    if (props.role !== 'ADMIN') return;
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [props.role, load]);
  const save = async () => {
    if (!fields.phoneNumberId.trim() || !fields.wabaId.trim()) { setNotice('Informe os IDs do número e da WABA.'); return; }
    setBusy('save'); setNotice('');
    try {
      const body: Record<string, unknown> = { ...fields, accessToken: undefined, appSecret: undefined, templates };
      delete body.accessToken; delete body.appSecret;
      if (fields.accessToken.trim()) body.accessToken = fields.accessToken.trim();
      if (fields.appSecret.trim()) body.appSecret = fields.appSecret.trim();
      await apiRequest('/admin/meta', { method: 'PUT', body: JSON.stringify(body) });
      setFields((value) => ({ ...value, accessToken: '', appSecret: '' }));
      setNotice('Configuração salva. Segredos cifrados no servidor; os campos permanecem mascarados.'); await load();
    } catch (error: any) { setNotice(error.message || 'Não foi possível salvar a configuração.'); }
    finally { setBusy(''); }
  };
  const test = async () => {
    setBusy('test'); setNotice('');
    try { const result = await apiRequest<{ message: string; simulated: boolean; ok: boolean }>('/admin/meta/test', { method: 'POST', body: '{}' }); setNotice(result.message || (result.simulated ? 'Teste em simulação; nenhuma conexão externa foi feita.' : 'Conexão validada sem envio de mensagem.')); await load(); }
    catch (error: any) { setNotice(error.message || 'A configuração não foi validada.'); }
    finally { setBusy(''); }
  };
  const changeMode = async (mode: Mode) => {
    setBusy(`mode-${mode}`); setNotice('');
    try { await apiRequest('/admin/meta/mode', { method: 'PATCH', body: JSON.stringify({ mode }) }); setNotice(mode === 'SIMULATION' ? 'Modo de simulação ativo; nenhum envio real será feito.' : `Modo ${mode === 'OFF' ? 'desligado' : 'ativo'} salvo pelo servidor.`); await load(); }
    catch (error: any) { setNotice(error.message || 'O servidor bloqueou a alteração do modo.'); }
    finally { setBusy(''); }
  };
  const generateToken = async () => {
    setBusy('token'); setNotice('');
    try { const result = await apiRequest<{ token: string; webhookUrl: string | null }>('/admin/meta/verify-token', { method: 'POST', body: '{}' }); setGeneratedToken(result.token); setNotice('Token de verificação salvo cifrado. Copie agora; ele não será mostrado outra vez.'); await load(); }
    catch (error: any) { setNotice(error.message || 'Não foi possível gerar o token do webhook.'); }
    finally { setBusy(''); }
  };
  const copy = async (text: string, label: string, sensitive = false) => {
    try { await Clipboard.setStringAsync(text, sensitive ? { android: { isSensitive: true } } : undefined); setNotice(`${label} copiado.`); }
    catch { setNotice(`Não foi possível copiar ${label.toLowerCase()}.`); }
  };
  const updateTemplate = (key: string, field: 'name' | 'language', value: string) => setTemplates((previous) => ({ ...previous, [key]: { ...(previous[key] || { name: key, language: 'pt_BR' }), [field]: value } }));

  if (props.role !== 'ADMIN') return <View style={cardStyle}><Text style={{ fontWeight: '800', color: '#0f172a' }}>Meta/API oficial</Text><Text style={{ color: '#64748b', fontSize: 12 }}>Configurações disponíveis somente para administradores, igual ao painel web.</Text></View>;
  return <View style={{ gap: 10 }}>
    <View style={cardStyle}>
      <Text style={{ color: '#0f172a', fontSize: 14, fontWeight: '800' }}>Meta / API oficial · {config?.account.active ? 'número conectado' : 'número inativo'}</Text>
      <Text style={{ color: '#64748b', fontSize: 11 }}>Modo: {config?.mode || 'carregando'} · transporte {config?.transport || '—'} · versão {config?.version ?? '—'}</Text>
      {notice ? <Text accessibilityRole="alert" style={{ color: notice.toLowerCase().includes('não foi') || notice.toLowerCase().includes('bloqueou') ? '#be123c' : '#047857', fontSize: 11, marginTop: 5 }}>{notice}</Text> : null}
      <Text style={labelStyle}>Token de acesso · {config?.secrets.accessToken?.configured ? `salvo ${config.secrets.accessToken.masked || '••••••'}` : 'não configurado'}</Text><TextInput value={fields.accessToken} onChangeText={(accessToken) => setFields((value) => ({ ...value, accessToken }))} secureTextEntry autoCapitalize="none" autoComplete="off" placeholder="Deixe vazio para manter" style={fieldStyle} />
      <Text style={labelStyle}>App Secret · {config?.secrets.appSecret?.configured ? `salvo ${config.secrets.appSecret.masked || '••••••'}` : 'não configurado'}</Text><TextInput value={fields.appSecret} onChangeText={(appSecret) => setFields((value) => ({ ...value, appSecret }))} secureTextEntry autoCapitalize="none" autoComplete="off" placeholder="Deixe vazio para manter" style={fieldStyle} />
      <Text style={labelStyle}>Phone Number ID · exibido mascarado</Text><TextInput value={fields.phoneNumberId} onChangeText={(phoneNumberId) => setFields((value) => ({ ...value, phoneNumberId }))} secureTextEntry autoCapitalize="none" style={fieldStyle} />
      <Text style={labelStyle}>WABA ID · exibido mascarado</Text><TextInput value={fields.wabaId} onChangeText={(wabaId) => setFields((value) => ({ ...value, wabaId }))} secureTextEntry autoCapitalize="none" style={fieldStyle} />
      <Text style={labelStyle}>Número exibido (opcional)</Text><TextInput value={fields.displayNumber} onChangeText={(displayNumber) => setFields((value) => ({ ...value, displayNumber }))} keyboardType="phone-pad" style={fieldStyle} />
      <Text style={labelStyle}>Apelido</Text><TextInput value={fields.alias} onChangeText={(alias) => setFields((value) => ({ ...value, alias }))} style={fieldStyle} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 7 }}><Pressable disabled={!!busy} onPress={() => void save()} style={{ padding: 10, backgroundColor: '#059669', borderRadius: 10 }}><Text style={{ color: 'white', fontWeight: '800', fontSize: 11 }}>{busy === 'save' ? 'Salvando…' : 'Salvar Meta/API'}</Text></Pressable><Pressable disabled={!!busy} onPress={() => void test()} style={{ padding: 10, backgroundColor: '#e2e8f0', borderRadius: 10 }}><Text style={{ color: '#334155', fontWeight: '800', fontSize: 11 }}>{busy === 'test' ? 'Testando…' : 'Testar conexão'}</Text></Pressable><Pressable disabled={!!busy} onPress={() => void load()} style={{ padding: 10, backgroundColor: '#f1f5f9', borderRadius: 10 }}><Text style={{ color: '#334155', fontWeight: '700', fontSize: 11 }}>Atualizar</Text></Pressable></View>
      <Text style={{ color: '#64748b', fontSize: 10 }}>Teste de conexão não envia mensagens. Credenciais novas só são aceitas ao salvar e ficam cifradas no servidor.</Text>
    </View>
    <View style={cardStyle}>
      <Text style={{ color: '#0f172a', fontSize: 13, fontWeight: '800' }}>Webhook</Text>
      <Text style={labelStyle}>URL</Text><Text selectable style={{ color: '#334155', fontSize: 11 }}>{config?.webhookUrl || 'PUBLIC_BASE_URL ainda não forma uma URL pública.'}</Text>
      {config?.webhookUrl && <Pressable onPress={() => void copy(config.webhookUrl!, 'URL do webhook')} style={{ alignSelf: 'flex-start', padding: 8, backgroundColor: '#f1f5f9', borderRadius: 9 }}><Text style={{ color: '#334155', fontSize: 10, fontWeight: '700' }}>Copiar URL</Text></Pressable>}
      <Text style={labelStyle}>Token de verificação salvo · {config?.secrets.verifyToken?.configured ? config.secrets.verifyToken.masked : 'ainda não gerado'}</Text>
      <Pressable disabled={!!busy} onPress={() => void generateToken()} style={{ alignSelf: 'flex-start', padding: 9, backgroundColor: '#e2e8f0', borderRadius: 9 }}><Text style={{ color: '#334155', fontSize: 10, fontWeight: '700' }}>{busy === 'token' ? 'Gerando…' : 'Gerar novo token'}</Text></Pressable>
      {generatedToken && <View style={{ gap: 5, padding: 9, borderRadius: 10, backgroundColor: '#fffbeb' }}><Text selectable style={{ fontFamily: 'monospace', color: '#713f12', fontSize: 11 }}>{generatedToken}</Text><Pressable onPress={() => void copy(generatedToken, 'Token de verificação', true)} style={{ alignSelf: 'flex-start', padding: 8, backgroundColor: 'white', borderRadius: 8 }}><Text style={{ fontSize: 10, color: '#713f12', fontWeight: '800' }}>Copiar token</Text></Pressable><Text style={{ color: '#92400e', fontSize: 10 }}>Exibição única nesta sessão; configure o webhook da Meta e mantenha o token protegido.</Text></View>}
      <Text style={{ color: '#64748b', fontSize: 10 }}>Webhook verificado: {config?.webhookVerifiedAt ? new Date(config.webhookVerifiedAt).toLocaleString('pt-BR') : 'aguardando validação da Meta'}</Text>
    </View>
    <View style={cardStyle}>
      <Text style={{ color: '#0f172a', fontSize: 13, fontWeight: '800' }}>Modelos oficiais D-1 / D+1 e demais templates</Text>
      {templateKeys.map(([key, title]) => <View key={key} style={{ paddingVertical: 4 }}><Text style={{ color: '#334155', fontSize: 11, fontWeight: '700' }}>{title} · {templates[key]?.status || 'não testado'}</Text><TextInput value={templates[key]?.name || key} onChangeText={(value) => updateTemplate(key, 'name', value)} placeholder="Nome exato do modelo" style={fieldStyle} /><TextInput value={templates[key]?.language || 'pt_BR'} onChangeText={(value) => updateTemplate(key, 'language', value)} placeholder="pt_BR" style={fieldStyle} /></View>)}
      <Text style={{ color: '#64748b', fontSize: 10 }}>Os modelos são cadastrados e aprovados no painel da Meta; o app grava nomes/idiomas e testa a configuração salva.</Text>
    </View>
    <View style={cardStyle}>
      <Text style={{ color: '#0f172a', fontSize: 13, fontWeight: '800' }}>Modo de envio</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{([['OFF', 'Desligado'], ['SIMULATION', 'Simulação'], ['ACTIVE', 'Ativo']] as const).map(([mode, title]) => <Pressable key={mode} disabled={!!busy} onPress={() => void changeMode(mode)} style={{ padding: 9, borderRadius: 9, backgroundColor: config?.mode === mode ? '#d1fae5' : '#f1f5f9' }}><Text style={{ color: '#334155', fontSize: 10, fontWeight: '800' }}>{title}{config?.mode === mode ? ' ✓' : ''}</Text></Pressable>)}</View>
      <Text style={{ color: '#64748b', fontSize: 10 }}>Elegibilidade oficial: {config?.policyEligible ? 'confirmada' : 'não confirmada'}. O servidor bloqueia ativação até todas as validações necessárias.</Text>
    </View>
    <View style={cardStyle}>
      <Text style={{ color: '#0f172a', fontSize: 13, fontWeight: '800' }}>Envios, simulações e auditoria (somente leitura)</Text>
      <Text style={{ color: '#334155', fontSize: 11, fontWeight: '700' }}>Fila D-1/D+1 · {operations.dispatches.length} registro(s)</Text>
      {operations.dispatches.slice(0, 12).map((item) => <Text key={item.id} style={{ color: '#64748b', fontSize: 10 }}>{item.customer?.name || 'Cliente'} · {item.type} · {item.status} · {new Date(item.createdAt).toLocaleString('pt-BR')}</Text>)}
      {!operations.dispatches.length && <Text style={{ color: '#64748b', fontSize: 10 }}>Nenhum envio registrado.</Text>}
      <Text style={{ color: '#334155', fontSize: 11, fontWeight: '700', marginTop: 7 }}>Simulações recentes · {operations.simulations.length}</Text>
      {operations.simulations.slice(0, 8).map((item) => <Text key={item.id} style={{ color: '#64748b', fontSize: 10 }}>{new Date(item.createdAt).toLocaleString('pt-BR')} · elegível {item.eligible ? 'sim' : 'não'} · {item.reason || 'sem motivo registrado'}</Text>)}
      <Text style={{ color: '#334155', fontSize: 11, fontWeight: '700', marginTop: 7 }}>Auditoria administrativa</Text>
      {operations.audit.slice(0, 12).map((item) => <Text key={item.id} style={{ color: '#64748b', fontSize: 10 }}>{new Date(item.createdAt).toLocaleString('pt-BR')} · {item.actor?.name || item.actor?.email || 'Administrador'} · {item.action} · {item.result}</Text>)}
      {!operations.audit.length && <Text style={{ color: '#64748b', fontSize: 10 }}>Nenhuma alteração administrativa registrada.</Text>}
    </View>
  </View>;
}

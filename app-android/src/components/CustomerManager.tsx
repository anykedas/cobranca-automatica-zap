import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { apiRequest } from '../api';

type Origin = 'ONE' | 'TWO';
export type ManagedCustomer = {
  id: string; name: string; phone: string; dueDate: string; amount: number | string | null;
  status: 'ACTIVE' | 'INACTIVE'; originNumber: Origin | 'UNKNOWN'; channel: 'MANUAL' | 'OFFICIAL';
  recurrence: 'MENSAL' | 'TRIMESTRAL' | 'SEMESTRAL' | 'ANUAL'; migrationStatus: string;
  notes?: string | null; customMessage?: string | null; optInAt?: string | null; optInSource?: string | null; optOutAt?: string | null; optOutSource?: string | null;
  payments?: { id: string; amount: string | number; paidAt: string; dueDateReference: string; recordedBy?: { name: string } | null }[];
};
type Payment = { id: string; amount: string | number; paidAt: string; dueDateReference: string; notes?: string | null; recordedBy?: { name: string } | null };

const dateText = (value?: string | null) => value ? new Date(value).toLocaleDateString('pt-BR') : '—';
const monthKey = (value: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(value).slice(0, 7);
const todayKey = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const defaultContactMessage = 'Olá {nome}! Tudo bem?\n\nEstou entrando em contato para informar que meu número anterior foi bloqueado e, por isso, estou utilizando este novo número para continuar nosso atendimento.\n\nA partir de agora, este será meu número de contato. Peço, por gentileza, que salve este número na sua agenda para facilitar nossas próximas conversas.\n\nQualquer dúvida ou necessidade, pode falar comigo por aqui.\n\nObrigado pela compreensão!';
const inputStyle = { minHeight: 42, borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, color: '#0f172a', backgroundColor: 'white' as const, marginTop: 6 };
const cardStyle = { borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: 'white' as const, padding: 13, gap: 7 };
const labelStyle = { color: '#334155', fontSize: 11, fontWeight: '700' as const, marginTop: 5 };

export function CustomerManager(props: {
  origin: Origin; customers: ManagedCustomer[]; busy: string;
  onRefresh: () => Promise<void>; onOpen: (customer: ManagedCustomer) => void; onMigrate: (customer: ManagedCustomer) => void;
  onPaid: (customer: ManagedCustomer) => void; onNotice: (message: string) => void;
}) {
  const { origin, customers, busy, onRefresh, onOpen, onMigrate, onPaid, onNotice } = props;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE' | 'CURRENT' | 'OVERDUE' | 'PAID'>('ALL');
  const [editing, setEditing] = useState<ManagedCustomer | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [historyId, setHistoryId] = useState('');
  const [history, setHistory] = useState<Payment[]>([]);
  const [progress, setProgress] = useState<Record<string, { status: 'PENDING' | 'OPENED' | 'COMPLETED'; openedAt?: string | null; completedAt?: string | null }>>({});
  const [manualMessage, setManualMessage] = useState(defaultContactMessage);
  const [form, setForm] = useState({ name: '', phone: '', amount: '', dueDate: todayKey(), recurrence: 'MENSAL', status: 'ACTIVE', originNumber: origin, notes: '', customMessage: '', consentAction: 'NONE' as 'NONE' | 'OPT_IN' | 'OPT_OUT', consentSource: '' });
  const chipCustomers = useMemo(() => customers.filter((customer) => customer.originNumber === origin).filter((customer) => {
    const search = query.trim().toLowerCase();
    if (search && !`${customer.name} ${customer.phone}`.toLowerCase().includes(search)) return false;
    if (filter === 'ACTIVE' || filter === 'INACTIVE') return customer.status === filter;
    if (customer.status !== 'ACTIVE') return false;
    const paidThisMonth = customer.payments?.some((payment) => monthKey(new Date(payment.paidAt)) === monthKey()) || false;
    if (filter === 'PAID') return paidThisMonth;
    if (filter === 'OVERDUE') return !paidThisMonth && customer.dueDate.slice(0, 10) < todayKey();
    if (filter === 'CURRENT') return !paidThisMonth && customer.dueDate.slice(0, 10) >= todayKey();
    return true;
  }).sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()), [customers, origin, query, filter]);

  const loadProgress = useCallback(async () => {
    try {
      const [contactResult, settingsResult] = await Promise.all([
        apiRequest<{ items: { customerId: string; status: 'PENDING' | 'OPENED' | 'COMPLETED'; openedAt?: string | null; completedAt?: string | null }[] }>('/contact-center'),
        apiRequest<{ settings: { key: string; value: string }[] }>('/settings')
      ]);
      const next: Record<string, { status: 'PENDING' | 'OPENED' | 'COMPLETED'; openedAt?: string | null; completedAt?: string | null }> = {};
      for (const item of contactResult.items || []) next[item.customerId] = item;
      setProgress(next);
      const sharedMessage = settingsResult.settings?.find((item) => item.key === 'CONTACT_CENTER_MESSAGE')?.value;
      if (sharedMessage) setManualMessage(sharedMessage);
    } catch { /* A central de contatos pode estar indisponível enquanto a lista de clientes segue utilizável. */ }
  }, []);
  useEffect(() => { const timer = setTimeout(() => { void loadProgress(); }, 0); return () => clearTimeout(timer); }, [loadProgress]);

  const beginCreate = () => {
    setEditing(null); setCreating(true);
    setForm({ name: '', phone: '', amount: '', dueDate: todayKey(), recurrence: 'MENSAL', status: 'ACTIVE', originNumber: origin, notes: '', customMessage: '', consentAction: 'NONE', consentSource: '' });
  };
  const beginEdit = (customer: ManagedCustomer) => {
    setCreating(false); setEditing(customer);
    setForm({ name: customer.name, phone: customer.phone, amount: customer.amount == null ? '' : String(customer.amount), dueDate: customer.dueDate.slice(0, 10), recurrence: customer.recurrence, status: customer.status, originNumber: customer.originNumber === 'TWO' ? 'TWO' : 'ONE', notes: customer.notes || '', customMessage: customer.customMessage || '', consentAction: 'NONE', consentSource: '' });
  };
  const closeForm = () => { setCreating(false); setEditing(null); };
  const save = async () => {
    if (form.name.trim().length < 2 || form.phone.replace(/\D/g, '').length < 10 || !/^\d{4}-\d{2}-\d{2}$/.test(form.dueDate)) {
      onNotice('Confira nome, telefone com DDD e vencimento no formato AAAA-MM-DD.'); return;
    }
    const amount = form.amount.trim() ? Number(form.amount.replace(',', '.')) : null;
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) { onNotice('Informe um valor maior que zero ou deixe o campo vazio.'); return; }
    if (form.consentAction !== 'NONE' && form.consentSource.trim().length < 2) { onNotice('Informe como o consentimento foi registrado.'); return; }
    const payload = { name: form.name.trim(), phone: form.phone.trim(), amount, dueDate: form.dueDate, recurrence: form.recurrence, originNumber: form.originNumber, status: form.status, notes: form.notes.trim() || null, customMessage: form.customMessage.trim() || null };
    let customerSaved = false;
    setSaving(true);
    try {
      const result = await apiRequest<{ customer: ManagedCustomer }>(editing ? `/customers/${editing.id}` : '/customers', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(payload) });
      customerSaved = true;
      if (form.consentAction !== 'NONE') await apiRequest(`/customers/${result.customer.id}/consent`, { method: 'PATCH', body: JSON.stringify({ action: form.consentAction, source: form.consentSource.trim() }) });
      closeForm(); await onRefresh(); onNotice(editing ? 'Cliente atualizado. Vencimento, origem e dados foram salvos.' : form.originNumber === 'ONE' ? 'Cliente cadastrado no Chip 1; o ciclo D-1/D+1 segue a configuração do servidor.' : 'Cliente cadastrado no Chip 2, em modo manual.');
    } catch (error: any) {
      if (customerSaved) { closeForm(); await onRefresh(); onNotice(`Cadastro salvo, mas o consentimento não foi registrado: ${error.message || 'tente novamente no cadastro do cliente.'}`); }
      else onNotice(error.message || 'Não foi possível salvar o cadastro.');
    }
    finally { setSaving(false); }
  };
  const showHistory = async (customer: ManagedCustomer) => {
    if (historyId === customer.id) { setHistoryId(''); return; }
    setHistoryId(customer.id); setHistory([]);
    try { const result = await apiRequest<{ payments: Payment[] }>(`/payments/customer/${customer.id}/history`); setHistory(result.payments || []); }
    catch (error: any) { setHistoryId(''); onNotice(error.message || 'Não foi possível carregar o histórico.'); }
  };
  const deactivateAfterConflict = (customer: ManagedCustomer) => Alert.alert('Manter histórico do cliente?', 'Este cliente possui pagamentos ou conversas. A exclusão definitiva não é permitida para preservar os registros. Deseja desativá-lo, como no painel web?', [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Desativar cliente', style: 'destructive', onPress: () => { void (async () => { try { await apiRequest(`/customers/${customer.id}`, { method: 'PUT', body: JSON.stringify({ status: 'INACTIVE' }) }); await onRefresh(); onNotice('Cliente desativado. Histórico preservado.'); } catch (error: any) { onNotice(error.message || 'Não foi possível desativar o cliente.'); } })(); } }
  ]);
  const remove = (customer: ManagedCustomer) => Alert.alert('Excluir cliente?', `${customer.name} será removido somente se não houver histórico.`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Excluir', style: 'destructive', onPress: () => { void (async () => { try { await apiRequest(`/customers/${customer.id}`, { method: 'DELETE' }); await onRefresh(); onNotice('Cliente excluído.'); } catch (error: any) { if (error.status === 409) deactivateAfterConflict(customer); else onNotice(error.message || 'Não foi possível excluir o cliente.'); } })(); } }
  ]);
  const toggleStatus = async (customer: ManagedCustomer) => {
    const next = customer.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    Alert.alert(next === 'INACTIVE' ? 'Desativar cliente?' : 'Reativar cliente?', `${customer.name} ficará ${next === 'INACTIVE' ? 'fora dos ciclos de cobrança' : 'ativo novamente'}.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: next === 'INACTIVE' ? 'Desativar' : 'Reativar', onPress: () => { void (async () => { try { await apiRequest(`/customers/${customer.id}`, { method: 'PUT', body: JSON.stringify({ status: next }) }); await onRefresh(); onNotice(next === 'INACTIVE' ? 'Cliente desativado.' : 'Cliente reativado.'); } catch (error: any) { onNotice(error.message || 'Não foi possível alterar o status.'); } })(); } }
    ]);
  };
  const openManualContact = async (customer: ManagedCustomer) => {
    if (progress[customer.id]?.status === 'COMPLETED') { onNotice('Este contato está concluído. Reabra-o para iniciar nova conversa.'); return; }
    let digits = customer.phone.replace(/\D/g, '');
    if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
    if (digits.length < 12) { onNotice('Telefone inválido. Confira o DDI e o DDD antes de abrir o WhatsApp.'); return; }
    try {
      await apiRequest(`/contact-center/${customer.id}/open`, { method: 'POST', body: '{}' });
      setProgress((previous) => ({ ...previous, [customer.id]: { ...previous[customer.id], status: 'OPENED', openedAt: new Date().toISOString() } }));
      const template = customer.customMessage?.trim() || manualMessage;
      const message = template.replaceAll('{nome}', customer.name);
      await Linking.openURL(`https://wa.me/${digits}?text=${encodeURIComponent(message)}`);
    } catch (error: any) { onNotice(error.message || 'Não foi possível registrar ou abrir o contato manual.'); }
  };
  const setContactProgress = async (customer: ManagedCustomer, action: 'complete' | 'reopen') => {
    try {
      const result = await apiRequest<{ progress: { status: 'PENDING' | 'OPENED' | 'COMPLETED'; openedAt?: string | null; completedAt?: string | null } }>(`/contact-center/${customer.id}/${action}`, { method: 'POST', body: '{}' });
      setProgress((previous) => ({ ...previous, [customer.id]: { ...result.progress } }));
      onNotice(action === 'complete' ? 'Contato marcado como realizado.' : 'Contato reaberto na fila manual.');
    } catch (error: any) { onNotice(error.message || 'Não foi possível atualizar o progresso do contato.'); }
  };

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 24 }}>
    <Text style={{ color: '#64748b', fontSize: 11 }}>{origin === 'ONE' ? 'Clientes da origem Chip 1 · elegibilidade de cobrança gerenciada pelo servidor.' : 'Clientes da origem Chip 2 · contato manual até migração aprovada.'} · {chipCustomers.length} resultado(s)</Text>
    <View style={{ flexDirection: 'row', gap: 7 }}><TextInput placeholder="Buscar nome ou telefone" value={query} onChangeText={setQuery} style={[inputStyle, { flex: 1, marginTop: 0 }]} /><Pressable onPress={() => void onRefresh()} style={{ paddingHorizontal: 12, justifyContent: 'center', borderRadius: 10, backgroundColor: '#e2e8f0' }}><Text style={{ color: '#334155', fontWeight: '700', fontSize: 12 }}>Atualizar</Text></Pressable></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>{([['ALL', 'Todos'], ['CURRENT', 'Em dia'], ['OVERDUE', 'Vencidos'], ['PAID', 'Pagos no mês'], ['INACTIVE', 'Inativos']] as const).map(([key, title]) => <Pressable key={key} onPress={() => setFilter(key)} style={{ paddingVertical: 8, paddingHorizontal: 11, borderRadius: 20, backgroundColor: filter === key ? '#d1fae5' : 'white', borderWidth: 1, borderColor: filter === key ? '#6ee7b7' : '#e2e8f0' }}><Text style={{ color: filter === key ? '#047857' : '#475569', fontSize: 11, fontWeight: '700' }}>{title}</Text></Pressable>)}</ScrollView>
    <Pressable onPress={beginCreate} style={{ minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#059669' }}><Text style={{ color: 'white', fontWeight: '800', fontSize: 13 }}>+ Cadastrar cliente no Chip {origin === 'ONE' ? '1' : '2'}</Text></Pressable>
    {(creating || editing) && <View style={cardStyle}>
      <Text style={{ color: '#0f172a', fontSize: 15, fontWeight: '800' }}>{editing ? 'Editar cliente' : 'Novo cliente'}</Text>
      <Text style={labelStyle}>Chip/origem</Text><View style={{ flexDirection: 'row', gap: 7, marginTop: 6 }}>{(['ONE', 'TWO'] as const).map((value) => <Pressable key={value} onPress={() => setForm((current) => ({ ...current, originNumber: value }))} style={{ padding: 9, borderRadius: 9, backgroundColor: form.originNumber === value ? '#d1fae5' : '#f1f5f9' }}><Text style={{ fontSize: 11, color: '#334155', fontWeight: '700' }}>Chip {value === 'ONE' ? '1' : '2'}</Text></Pressable>)}</View>
      <Text style={labelStyle}>Nome</Text><TextInput value={form.name} onChangeText={(name) => setForm((current) => ({ ...current, name }))} style={inputStyle} />
      <Text style={labelStyle}>Telefone com DDD</Text><TextInput value={form.phone} onChangeText={(phone) => setForm((current) => ({ ...current, phone }))} keyboardType="phone-pad" style={inputStyle} />
      <Text style={labelStyle}>Valor (R$)</Text><TextInput value={form.amount} onChangeText={(amount) => setForm((current) => ({ ...current, amount }))} keyboardType="decimal-pad" placeholder="Deixe vazio se não houver valor" style={inputStyle} />
      <Text style={labelStyle}>Data de vencimento (AAAA-MM-DD)</Text><TextInput value={form.dueDate} onChangeText={(dueDate) => setForm((current) => ({ ...current, dueDate }))} placeholder="2026-12-31" style={inputStyle} />
      <Text style={labelStyle}>Recorrência</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>{(['MENSAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL'] as const).map((value) => <Pressable key={value} onPress={() => setForm((current) => ({ ...current, recurrence: value }))} style={{ padding: 8, borderRadius: 9, backgroundColor: form.recurrence === value ? '#d1fae5' : '#f1f5f9' }}><Text style={{ fontSize: 10, color: '#334155', fontWeight: '700' }}>{value}</Text></Pressable>)}</View>
      <Text style={labelStyle}>Observações</Text><TextInput value={form.notes} onChangeText={(notes) => setForm((current) => ({ ...current, notes }))} multiline style={[inputStyle, { minHeight: 64, textAlignVertical: 'top' }]} />
      <Text style={labelStyle}>Mensagem personalizada</Text><TextInput value={form.customMessage} onChangeText={(customMessage) => setForm((current) => ({ ...current, customMessage }))} multiline style={[inputStyle, { minHeight: 64, textAlignVertical: 'top' }]} />
      <Text style={labelStyle}>Consentimento registrado</Text><Text style={{ color: '#64748b', fontSize: 10 }}>Escolha somente quando houver manifestação explícita do cliente. Sem consentimento, nenhuma autorização é presumida.</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>{([['NONE', 'Sem alteração'], ['OPT_IN', 'Registrar opt-in'], ['OPT_OUT', 'Registrar opt-out']] as const).map(([value, title]) => <Pressable key={value} onPress={() => setForm((current) => ({ ...current, consentAction: value }))} style={{ padding: 8, borderRadius: 9, backgroundColor: form.consentAction === value ? value === 'OPT_OUT' ? '#ffe4e6' : '#d1fae5' : '#f1f5f9' }}><Text style={{ fontSize: 10, color: '#334155', fontWeight: '700' }}>{title}</Text></Pressable>)}</View>{form.consentAction !== 'NONE' && <><Text style={labelStyle}>Como foi registrado (mínimo 2 caracteres)</Text><TextInput value={form.consentSource} onChangeText={(consentSource) => setForm((current) => ({ ...current, consentSource }))} placeholder="Ex.: autorização verbal em 18/12/2026" style={inputStyle} /></>}
      {editing && <View style={{ flexDirection: 'row', gap: 7, marginTop: 5 }}>{(['ACTIVE', 'INACTIVE'] as const).map((value) => <Pressable key={value} onPress={() => setForm((current) => ({ ...current, status: value }))} style={{ padding: 9, borderRadius: 9, backgroundColor: form.status === value ? '#d1fae5' : '#f1f5f9' }}><Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>{value === 'ACTIVE' ? 'Ativo' : 'Inativo'}</Text></Pressable>)}</View>}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}><Pressable onPress={closeForm} style={{ padding: 11, backgroundColor: '#f1f5f9', borderRadius: 10 }}><Text style={{ color: '#475569', fontWeight: '700' }}>Cancelar</Text></Pressable><Pressable disabled={saving} onPress={() => void save()} style={{ padding: 11, backgroundColor: '#059669', borderRadius: 10 }}><Text style={{ color: 'white', fontWeight: '800' }}>{saving ? 'Salvando…' : 'Salvar cliente'}</Text></Pressable></View>
    </View>}
    {chipCustomers.map((customer) => {
      const lastPayment = customer.payments?.[0];
      const paidThisMonth = !!lastPayment && monthKey(new Date(lastPayment.paidAt)) === monthKey();
      const overdue = customer.status === 'ACTIVE' && !paidThisMonth && customer.dueDate.slice(0, 10) < todayKey();
      return <View key={customer.id} style={cardStyle}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ flex: 1 }}><Text style={{ color: '#0f172a', fontSize: 14, fontWeight: '800' }}>{customer.name}</Text><Text style={{ color: '#64748b', fontSize: 12, marginTop: 2 }}>{customer.phone}</Text></View><Text style={{ color: customer.status === 'INACTIVE' ? '#64748b' : paidThisMonth ? '#047857' : overdue ? '#be123c' : '#0369a1', fontSize: 10, fontWeight: '800' }}>{customer.status === 'INACTIVE' ? 'INATIVO' : paidThisMonth ? 'PAGO NO MÊS' : overdue ? 'VENCIDO' : 'EM DIA'}</Text></View>
        <Text style={{ color: '#334155', fontSize: 12 }}>{customer.amount == null ? 'Valor não informado' : Number(customer.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} · vence {dateText(customer.dueDate)}</Text>
        <Text style={{ color: '#64748b', fontSize: 10 }}>Recorrência {customer.recurrence} · canal {customer.channel === 'OFFICIAL' ? 'oficial' : 'manual'}</Text>
        <Text style={{ color: '#64748b', fontSize: 10 }}>Origem {customer.originNumber === 'ONE' ? 'Chip 1' : 'Chip 2'} · consentimento {customer.optOutAt ? `opt-out (${customer.optOutSource || 'origem não informada'})` : customer.optInAt ? `opt-in (${customer.optInSource || 'origem não informada'})` : 'não registrado'}</Text>
        <Text style={{ color: '#64748b', fontSize: 10 }}>Central manual: {progress[customer.id]?.status === 'COMPLETED' ? 'concluído' : progress[customer.id]?.status === 'OPENED' ? 'WhatsApp aberto' : 'pendente'}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {customer.channel === 'OFFICIAL' ? <Pressable disabled={!!busy} onPress={() => onOpen(customer)} style={{ padding: 9, backgroundColor: '#059669', borderRadius: 9 }}><Text style={{ color: 'white', fontWeight: '800', fontSize: 10 }}>Abrir conversa oficial</Text></Pressable> : <Pressable disabled={!!busy} onPress={() => void openManualContact(customer)} style={{ padding: 9, backgroundColor: '#059669', borderRadius: 9 }}><Text style={{ color: 'white', fontWeight: '800', fontSize: 10 }}>Abrir WhatsApp manual</Text></Pressable>}
          {origin === 'TWO' && customer.channel === 'MANUAL' && <Pressable disabled={!!busy} onPress={() => onMigrate(customer)} style={{ padding: 9, backgroundColor: '#0f766e', borderRadius: 9 }}><Text style={{ color: 'white', fontWeight: '800', fontSize: 10 }}>Conversar pelo Chip 1</Text></Pressable>}
          {customer.channel === 'MANUAL' && progress[customer.id]?.status === 'COMPLETED' ? <Pressable onPress={() => void setContactProgress(customer, 'reopen')} style={{ padding: 9, backgroundColor: '#f1f5f9', borderRadius: 9 }}><Text style={{ color: '#334155', fontWeight: '700', fontSize: 10 }}>Reabrir contato</Text></Pressable> : customer.channel === 'MANUAL' ? <Pressable onPress={() => void setContactProgress(customer, 'complete')} style={{ padding: 9, backgroundColor: '#d1fae5', borderRadius: 9 }}><Text style={{ color: '#047857', fontWeight: '800', fontSize: 10 }}>Marcar contato realizado</Text></Pressable> : null}
          <Pressable onPress={() => beginEdit(customer)} style={{ padding: 9, backgroundColor: '#f1f5f9', borderRadius: 9 }}><Text style={{ color: '#334155', fontWeight: '700', fontSize: 10 }}>Editar</Text></Pressable>
          <Pressable onPress={() => void showHistory(customer)} style={{ padding: 9, backgroundColor: '#f1f5f9', borderRadius: 9 }}><Text style={{ color: '#334155', fontWeight: '700', fontSize: 10 }}>Pagamentos</Text></Pressable>
          {customer.status === 'ACTIVE' && <Pressable disabled={!!busy} onPress={() => onPaid(customer)} style={{ padding: 9, backgroundColor: '#d1fae5', borderRadius: 9 }}><Text style={{ color: '#047857', fontWeight: '800', fontSize: 10 }}>Marcar como pago</Text></Pressable>}
          <Pressable onPress={() => void toggleStatus(customer)} style={{ padding: 9, backgroundColor: '#fff7ed', borderRadius: 9 }}><Text style={{ color: '#9a3412', fontWeight: '700', fontSize: 10 }}>{customer.status === 'ACTIVE' ? 'Desativar' : 'Reativar'}</Text></Pressable>
          <Pressable onPress={() => remove(customer)} style={{ padding: 9, backgroundColor: '#fff1f2', borderRadius: 9 }}><Text style={{ color: '#be123c', fontWeight: '700', fontSize: 10 }}>Excluir</Text></Pressable>
        </View>
        {historyId === customer.id && <View style={{ borderTopWidth: 1, borderColor: '#e2e8f0', paddingTop: 7, gap: 6 }}><Text style={{ color: '#0f172a', fontWeight: '800', fontSize: 12 }}>Histórico de pagamentos</Text>{history.length ? history.map((payment) => <Text key={payment.id} style={{ color: '#475569', fontSize: 11 }}>{dateText(payment.paidAt)} · {Number(payment.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} · vencimento {dateText(payment.dueDateReference)}{payment.recordedBy?.name ? ` · ${payment.recordedBy.name}` : ''}</Text>) : <Text style={{ color: '#64748b', fontSize: 11 }}>Nenhum pagamento registrado.</Text>}</View>}
      </View>;
    })}
    {!chipCustomers.length && <Text style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>Nenhum cliente encontrado com este filtro.</Text>}
  </ScrollView>;
}

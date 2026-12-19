import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { apiRequest } from '../api';

type Expense = { id: string; name: string; category: string; description?: string | null; amount: number; dueDate: string; paidAt?: string | null; status: 'PENDING' | 'PAID' | 'CANCELLED'; notes?: string | null; whatsappId?: string | null; recurrence?: string | null; whatsapp?: { name: string } | null };
type Instance = { id: string; name: string; phone?: string | null };
const money = (value: unknown) => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const shortDate = (value?: string | null) => value ? new Date(value).toLocaleDateString('pt-BR') : '—';
const card = { borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: 'white' as const, padding: 13, gap: 6 };
const input = { minHeight: 41, borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, color: '#0f172a', backgroundColor: 'white' as const, marginTop: 5 };
const todayString = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const newForm = () => ({ name: '', category: 'Fornecedores', description: '', amount: '', dueDate: todayString(), paidAt: todayString(), status: 'PENDING', notes: '', whatsappId: 'all', recurrence: '' });

export function FinancePanel(props: { period: string; onNotice: (message: string) => void }) {
  const { period, onNotice } = props;
  const [stats, setStats] = useState<any>(null);
  const [monthly, setMonthly] = useState<any>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [form, setForm] = useState(newForm());
  const [editingId, setEditingId] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState('');
  const [year, month] = period.split('-').map(Number);
  const load = useCallback(async () => {
    const [nextStats, nextMonthly, expenseList] = await Promise.all([
      apiRequest<any>(`/finance/stats?month=${month}&year=${year}`),
      apiRequest<any>(`/finance/monthly-report?year=${year}`),
      apiRequest<{ expenses: Expense[] }>(`/finance/expenses?month=${month}&year=${year}`)
    ]);
    setStats(nextStats); setMonthly(nextMonthly); setExpenses(expenseList.expenses || []);
  }, [month, year]);
  useEffect(() => {
    const timer = setTimeout(() => { void Promise.all([load(), apiRequest<{ instances: Instance[] }>('/whatsapp').then((result) => setInstances(result.instances || []))]).catch((error: any) => onNotice(error.message || 'Não foi possível carregar o financeiro.')); }, 0);
    return () => clearTimeout(timer);
  }, [load, onNotice]);
  const startCreate = () => { setEditingId(''); setForm(newForm()); setShowForm(true); };
  const startEdit = (expense: Expense) => {
    setEditingId(expense.id); setShowForm(true);
    setForm({ name: expense.name, category: expense.category, description: expense.description || '', amount: String(expense.amount), dueDate: expense.dueDate.slice(0, 10), paidAt: (expense.paidAt || todayString()).slice(0, 10), status: expense.status, notes: expense.notes || '', whatsappId: expense.whatsappId || 'all', recurrence: expense.recurrence || '' });
  };
  const save = async () => {
    const amount = Number(form.amount.replace(',', '.'));
    if (!form.name.trim() || !Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(form.dueDate)) { setFeedback('Informe fornecedor, valor positivo e vencimento AAAA-MM-DD.'); return; }
    setBusy('save'); setFeedback('');
    const payload = { ...form, amount, whatsappId: form.whatsappId === 'all' ? null : form.whatsappId, recurrence: form.recurrence || null, paidAt: form.status === 'PAID' ? form.paidAt : null };
    try { await apiRequest(editingId ? `/finance/expenses/${editingId}` : '/finance/expenses', { method: editingId ? 'PUT' : 'POST', body: JSON.stringify(payload) }); setShowForm(false); setEditingId(''); setForm(newForm()); await load(); setFeedback(editingId ? 'Despesa atualizada.' : 'Despesa cadastrada.'); }
    catch (error: any) { setFeedback(error.message || 'Não foi possível salvar a despesa.'); }
    finally { setBusy(''); }
  };
  const pay = (expense: Expense) => Alert.alert('Quitar fornecedor?', `Registrar pagamento de ${money(expense.amount)} para ${expense.name}?`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Confirmar pagamento', onPress: () => { void (async () => { setBusy(expense.id); try { await apiRequest(`/finance/expenses/${expense.id}/pay`, { method: 'PATCH', body: JSON.stringify({ paidAt: todayString() }) }); await load(); onNotice(expense.recurrence ? 'Despesa paga; o próximo ciclo foi criado conforme a recorrência.' : 'Despesa paga.'); } catch (error: any) { onNotice(error.message || 'Não foi possível quitar a despesa.'); } finally { setBusy(''); } })(); } }
  ]);
  const remove = (expense: Expense) => Alert.alert('Excluir despesa?', `Excluir o registro de ${expense.name}?`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Excluir', style: 'destructive', onPress: () => { void (async () => { try { await apiRequest(`/finance/expenses/${expense.id}`, { method: 'DELETE' }); await load(); setFeedback('Despesa excluída.'); } catch (error: any) { onNotice(error.message || 'Não foi possível excluir a despesa.'); } })(); } }
  ]);
  return <View style={{ gap: 10 }}>
    {stats && <View style={card}>
      <Text style={{ color: '#0f172a', fontSize: 14, fontWeight: '800' }}>Financeiro conforme payments e despesas · {period}</Text>
      <Text style={{ color: '#334155', fontSize: 11 }}>Recebido em payments: {money(stats.totalApprovedRevenue)} · {stats.paymentsCount} pagamento(s)</Text>
      <Text style={{ color: '#334155', fontSize: 11 }}>Clientes ativos: {stats.activeCustomersCount} · carteira: {money(stats.totalContractValue)}</Text>
      <Text style={{ color: '#334155', fontSize: 11 }}>Fornecedores pagos: {money(stats.totalSupplierExpensesPaid)} · pendentes: {money(stats.totalSupplierExpensesPending)}</Text>
      <Text style={{ color: '#047857', fontSize: 12, fontWeight: '800' }}>Lucro líquido realizado: {money(stats.netProfit)} · margem {stats.profitMargin}%</Text>
      <Text style={{ color: '#be123c', fontSize: 11 }}>Inadimplência: {money(stats.overdueAmount)} · {stats.overdueCount} cliente(s)</Text>
    </View>}
    {monthly && <View style={card}><Text style={{ color: '#0f172a', fontSize: 13, fontWeight: '800' }}>Demonstrativo mensal de {year}</Text><Text style={{ color: '#334155', fontSize: 11 }}>Receita anual {money(monthly.summary?.totalYearRevenue)} · fornecedores {money(monthly.summary?.totalYearExpenses)} · resultado {money(monthly.summary?.totalYearProfit)}</Text><ScrollView horizontal><View style={{ minWidth: 530 }}><View style={{ flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderColor: '#e2e8f0' }}>{['Mês', 'Receita', 'Despesas', 'Lucro', 'Pagamentos'].map((item) => <Text key={item} style={{ width: item === 'Mês' ? 95 : 105, color: '#64748b', fontSize: 10, fontWeight: '800' }}>{item}</Text>)}</View>{monthly.months?.map((item: any) => <View key={item.month} style={{ flexDirection: 'row', paddingVertical: 6 }}><Text style={{ width: 95, fontSize: 10, color: '#334155' }}>{item.fullMonthName}</Text><Text style={{ width: 105, fontSize: 10, color: '#334155' }}>{money(item.revenue)}</Text><Text style={{ width: 105, fontSize: 10, color: '#334155' }}>{money(item.expenses)}</Text><Text style={{ width: 105, fontSize: 10, color: item.profit >= 0 ? '#047857' : '#be123c' }}>{money(item.profit)}</Text><Text style={{ width: 105, fontSize: 10, color: '#334155' }}>{item.paymentsCount}</Text></View>)}</View></ScrollView></View>}
    <View style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: '#0f172a', fontSize: 14, fontWeight: '800' }}>Fornecedores e despesas ({expenses.length})</Text><Pressable onPress={startCreate} style={{ padding: 8, borderRadius: 9, backgroundColor: '#059669' }}><Text style={{ color: 'white', fontSize: 10, fontWeight: '800' }}>+ Cadastrar</Text></Pressable></View>
      {feedback ? <Text style={{ color: feedback.includes('não foi') ? '#be123c' : '#047857', fontSize: 11 }}>{feedback}</Text> : null}
      {showForm && <View style={{ padding: 10, borderRadius: 11, backgroundColor: '#f8fafc', gap: 4 }}>
        <Text style={{ color: '#0f172a', fontWeight: '800', fontSize: 12 }}>{editingId ? 'Editar despesa' : 'Nova despesa'}</Text>
        <TextInput placeholder="Fornecedor / serviço" value={form.name} onChangeText={(name) => setForm((current) => ({ ...current, name }))} style={input} />
        <TextInput placeholder="Categoria" value={form.category} onChangeText={(category) => setForm((current) => ({ ...current, category }))} style={input} />
        <TextInput placeholder="Descrição" value={form.description} onChangeText={(description) => setForm((current) => ({ ...current, description }))} style={input} />
        <TextInput placeholder="Valor" value={form.amount} onChangeText={(amount) => setForm((current) => ({ ...current, amount }))} keyboardType="decimal-pad" style={input} />
        <TextInput placeholder="Vencimento AAAA-MM-DD" value={form.dueDate} onChangeText={(dueDate) => setForm((current) => ({ ...current, dueDate }))} style={input} />
        <TextInput placeholder="Observações / pagamento" value={form.notes} onChangeText={(notes) => setForm((current) => ({ ...current, notes }))} style={input} />
        <Text style={{ color: '#64748b', fontSize: 10, marginTop: 6 }}>WhatsApp responsável</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{[{ id: 'all', name: 'Geral' }, ...instances].map((item) => <Pressable key={item.id} onPress={() => setForm((current) => ({ ...current, whatsappId: item.id }))} style={{ padding: 7, borderRadius: 8, backgroundColor: form.whatsappId === item.id ? '#d1fae5' : '#e2e8f0' }}><Text style={{ color: '#334155', fontSize: 10 }}>{item.name}</Text></Pressable>)}</View>
        <Text style={{ color: '#64748b', fontSize: 10, marginTop: 6 }}>Recorrência</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{[['', 'Pontual'], ['MENSAL', 'Mensal'], ['TRIMESTRAL', 'Trimestral'], ['SEMESTRAL', 'Semestral'], ['ANUAL', 'Anual']].map(([value, title]) => <Pressable key={value} onPress={() => setForm((current) => ({ ...current, recurrence: value }))} style={{ padding: 7, borderRadius: 8, backgroundColor: form.recurrence === value ? '#d1fae5' : '#e2e8f0' }}><Text style={{ color: '#334155', fontSize: 10 }}>{title}</Text></Pressable>)}</View>
        <View style={{ flexDirection: 'row', gap: 7, justifyContent: 'flex-end' }}><Pressable onPress={() => { setShowForm(false); setEditingId(''); }} style={{ padding: 9, backgroundColor: '#e2e8f0', borderRadius: 9 }}><Text style={{ color: '#334155', fontWeight: '700', fontSize: 10 }}>Cancelar</Text></Pressable><Pressable disabled={!!busy} onPress={() => void save()} style={{ padding: 9, backgroundColor: '#059669', borderRadius: 9 }}><Text style={{ color: 'white', fontWeight: '800', fontSize: 10 }}>{busy === 'save' ? 'Salvando…' : 'Salvar'}</Text></Pressable></View>
      </View>}
      {expenses.map((expense) => <View key={expense.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderColor: '#f1f5f9', gap: 4 }}><Text style={{ color: '#0f172a', fontSize: 12, fontWeight: '800' }}>{expense.name} · {money(expense.amount)}</Text><Text style={{ color: '#64748b', fontSize: 10 }}>{expense.category} · vence {shortDate(expense.dueDate)} · {expense.status === 'PAID' ? `paga ${shortDate(expense.paidAt)}` : expense.status === 'PENDING' ? 'pendente' : 'cancelada'} · {expense.whatsapp?.name || 'Geral'}{expense.recurrence ? ` · ${expense.recurrence}` : ''}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{expense.status === 'PENDING' && <Pressable disabled={!!busy} onPress={() => pay(expense)} style={{ padding: 7, borderRadius: 8, backgroundColor: '#d1fae5' }}><Text style={{ color: '#047857', fontSize: 10, fontWeight: '800' }}>Marcar como paga</Text></Pressable>}<Pressable onPress={() => startEdit(expense)} style={{ padding: 7, borderRadius: 8, backgroundColor: '#f1f5f9' }}><Text style={{ color: '#334155', fontSize: 10, fontWeight: '700' }}>Editar</Text></Pressable><Pressable onPress={() => remove(expense)} style={{ padding: 7, borderRadius: 8, backgroundColor: '#fff1f2' }}><Text style={{ color: '#be123c', fontSize: 10, fontWeight: '700' }}>Excluir</Text></Pressable></View></View>)}
    </View>
  </View>;
}

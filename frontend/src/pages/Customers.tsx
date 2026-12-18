import React, { useEffect, useState } from 'react';
import { 
  Users, 
  Plus, 
  Search, 
  Filter, 
  CheckCircle, 
  Send, 
  Edit2, 
  Trash2, 
  Eye, 
  Calendar, 
  DollarSign, 
  Smartphone,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  Clock,
  CheckCircle2,
  FileText,
  RotateCw,
  Database,
  X
} from 'lucide-react';
import { Modal } from '../components/Modal.js';
import { ContactsBackupPanel } from '../components/ContactsBackupPanel.js';
import { Customer, WhatsAppInstance, RecurrenceType, CustomerStatus, Payment, MessageHistory } from '../types/index.js';
import api from '../services/api.js';
import { formatDateOnly, toDateInputValue, calculateDaysDifference } from '../utils/date.js';

interface CustomersProps {
  onTriggerPaymentModal?: (customer: Customer) => void;
  onNavigateToOfficial?: (customerId: string) => void;
  initialDueFilter?: 'ALL' | 'OVERDUE' | 'TODAY' | 'TOMORROW' | 'UPCOMING_3' | 'UPCOMING_7';
  initialContactFilter?: 'ALL' | 'AWAITING' | 'SENT_TODAY';
  initialStatusFilter?: 'ALL' | 'ACTIVE' | 'INACTIVE';
}

export const Customers: React.FC<CustomersProps> = ({ initialDueFilter = 'ALL', initialContactFilter = 'ALL', initialStatusFilter = 'ALL', onNavigateToOfficial }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [whatsapps, setWhatsapps] = useState<WhatsAppInstance[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filtros e Busca
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dueFilter, setDueFilter] = useState<'ALL' | 'OVERDUE' | 'TODAY' | 'TOMORROW' | 'UPCOMING_3' | 'UPCOMING_7'>(initialDueFilter);
  const [contactFilter, setContactFilter] = useState<'ALL' | 'AWAITING' | 'SENT_TODAY'>(initialContactFilter);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>(initialStatusFilter);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Modais
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [sendMsgModalOpen, setSendMsgModalOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);

  // Cliente selecionado para ação
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerDetails, setCustomerDetails] = useState<any>(null);

  // Formulário de Cadastro/Edição
  const [formData, setFormData] = useState<{
    name: string;
    phone: string;
    dueDate: string;
    recurrence: RecurrenceType;
    amount: string;
    customMessage: string;
    status: CustomerStatus;
    notes: string;
    originNumber: 'ONE' | 'TWO' | 'UNKNOWN';
    consentAction: 'NONE' | 'OPT_IN' | 'OPT_OUT';
    consentSource: string;
  }>({
    name: '',
    phone: '',
    dueDate: toDateInputValue(new Date()),
    recurrence: 'MENSAL',
    amount: '',
    customMessage: '',
    status: 'ACTIVE',
    notes: '',
    originNumber: 'UNKNOWN',
    consentAction: 'NONE',
    consentSource: ''
  });

  // Formulário de Pagamento
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(toDateInputValue(new Date()));
  const [payNotes, setPayNotes] = useState('');
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);

  // Formulário de Envio Manual
  const [manualMessageText, setManualMessageText] = useState('');
  const [isSendingManual, setIsSendingManual] = useState(false);
  const [isConfirmingContact, setIsConfirmingContact] = useState(false);
  const [openedHistoryId, setOpenedHistoryId] = useState<string | null>(null);
  const [whatsAppUrl, setWhatsAppUrl] = useState('');
  const [whatsAppWebUrl, setWhatsAppWebUrl] = useState('');
  const [preparedMessage, setPreparedMessage] = useState('');

  // Carregar lista de clientes
  const fetchCustomers = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.append('search', debouncedSearch.trim());
      if (dueFilter !== 'ALL') params.append('dueFilter', dueFilter);
      if (contactFilter !== 'ALL') params.append('contactFilter', contactFilter);
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      params.append('page', String(page));
      params.append('limit', '15');

      const response = await api.get(`/customers?${params.toString()}`);
      setCustomers(response.data.customers);
      setTotalPages(response.data.pagination.totalPages);
      setTotalCount(response.data.pagination.total);
    } catch (error) {
      console.error('Erro ao buscar clientes:', error);
    } finally {
      setIsLoading(false);
    }
  };

  // Carregar WhatsApps disponíveis para o dropdown
  const fetchWhatsapps = async () => {
    try {
      const res = await api.get('/whatsapp');
      setWhatsapps(res.data.instances);
    } catch (error) {
      console.error('Erro ao buscar WhatsApps:', error);
    }
  };

  useEffect(() => {
    fetchWhatsapps();
  }, []);

  // Debounce da busca textual para digitação fluida sem requisições concorrentes
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    fetchCustomers();
  }, [debouncedSearch, dueFilter, contactFilter, statusFilter, page]);

  // Abertura do modal de criação
  const handleOpenCreate = () => {
    setFormData({
      name: '',
      phone: '',
      dueDate: toDateInputValue(new Date()),
      recurrence: 'MENSAL',
      amount: '',
      customMessage: '',
      status: 'ACTIVE',
      notes: '',
      originNumber: 'UNKNOWN',
      consentAction: 'NONE',
      consentSource: ''
    });
    setCreateModalOpen(true);
  };

  // Salvar novo cliente
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.consentAction !== 'NONE' && !formData.consentSource.trim()) { alert('Informe como o consentimento foi registrado.'); return; }
    try {
      const { consentAction, consentSource, ...customerData } = formData;
      const response = await api.post('/customers', {
        ...customerData,
        amount: formData.amount ? parseFloat(formData.amount) : null
      });
      if (consentAction !== 'NONE') await api.patch(`/customers/${response.data.customer.id}/consent`, { action: consentAction, source: consentSource.trim() });
      setCreateModalOpen(false);
      fetchCustomers();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Erro ao cadastrar cliente.');
    }
  };

  // Abertura do modal de edição
  const handleOpenEdit = (customer: Customer) => {
    setSelectedCustomer(customer);
    setFormData({
      name: customer.name,
      phone: customer.phone,
      dueDate: toDateInputValue(customer.dueDate),
      recurrence: customer.recurrence,
      amount: customer.amount ? String(customer.amount) : '',
      customMessage: customer.customMessage || '',
      status: customer.status,
      notes: customer.notes || '',
      originNumber: customer.originNumber || 'UNKNOWN',
      consentAction: 'NONE',
      consentSource: ''
    });
    setEditModalOpen(true);
  };

  // Salvar edição
  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    if (formData.consentAction !== 'NONE' && !formData.consentSource.trim()) { alert('Informe como o consentimento foi registrado.'); return; }
    try {
      const { consentAction, consentSource, ...customerData } = formData;
      await api.put(`/customers/${selectedCustomer.id}`, {
        ...customerData,
        amount: formData.amount ? parseFloat(formData.amount) : null
      });
      if (consentAction !== 'NONE') await api.patch(`/customers/${selectedCustomer.id}/consent`, { action: consentAction, source: consentSource.trim() });
      setEditModalOpen(false);
      fetchCustomers();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Erro ao atualizar cliente.');
    }
  };

  // Excluir cliente
  const handleDelete = async (customer: Customer) => {
    if (!confirm(`Deseja realmente excluir o cliente "${customer.name}"? Todo o histórico de cobrança deste cliente será mantido apenas para auditoria.`)) {
      return;
    }
    try {
      await api.delete(`/customers/${customer.id}`);
      fetchCustomers();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Erro ao excluir cliente.');
    }
  };

  // Abertura do modal de Pagamento
  const handleOpenPay = (customer: Customer) => {
    setSelectedCustomer(customer);
    setPayAmount(customer.amount ? String(customer.amount) : '');
    setPayDate(toDateInputValue(new Date()));
    setPayNotes(`Pagamento confirmado referente ao vencimento ${formatDateOnly(customer.dueDate)}`);
    setPayModalOpen(true);
  };

  // Confirmar pagamento
  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;

    try {
      setIsSubmittingPay(true);
      await api.post(`/payments/customer/${selectedCustomer.id}/pay`, {
        amount: payAmount ? parseFloat(payAmount) : null,
        paidAt: payDate,
        notes: payNotes
      });
      setPayModalOpen(false);
      fetchCustomers();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Erro ao registrar pagamento.');
    } finally {
      setIsSubmittingPay(false);
    }
  };

  // Abertura do modal de Detalhes
  const handleOpenDetails = async (customer: Customer) => {
    setSelectedCustomer(customer);
    setDetailsModalOpen(true);
    setCustomerDetails(null);
    try {
      const res = await api.get(`/customers/${customer.id}`);
      setCustomerDetails(res.data.customer);
    } catch (e) {
      console.error(e);
    }
  };

  // Abertura do modal de Envio Manual
  const handleOpenSendManual = (customer: Customer) => {
    setSelectedCustomer(customer);
    setManualMessageText(customer.customMessage || '');
    setOpenedHistoryId(null);
    setWhatsAppUrl('');
    setWhatsAppWebUrl('');
    setPreparedMessage('');    setSendMsgModalOpen(true);
  };

  // Abre o chat oficial com a mensagem preenchida. O envio continua manual.
  const handleOpenWhatsApp = async () => {
    if (!selectedCustomer) return;
    if (selectedCustomer.channel === 'OFFICIAL') {
      setSendMsgModalOpen(false);
      onNavigateToOfficial?.(selectedCustomer.id);
      return;
    }
    const popup = window.open('about:blank', '_blank');
    try {
      setIsSendingManual(true);
      const response = await api.post('/history/customer/' + selectedCustomer.id + '/open', {
        message: manualMessageText.trim() || undefined
      });
      setOpenedHistoryId(response.data.history.id);
      setPreparedMessage(response.data.history.message);
      setWhatsAppUrl(response.data.whatsappUrl);
      setWhatsAppWebUrl(response.data.whatsappWebUrl);
      // Sempre direcionar para o WhatsApp Web no navegador, sem acionar o app desktop.
      if (popup) popup.location.href = response.data.whatsappWebUrl || response.data.whatsappUrl;
    } catch (error: any) {
      if (popup) popup.close();
      alert(error.response?.data?.error || 'Não foi possível preparar o contato.');
    } finally {
      setIsSendingManual(false);
    }
  };

  const handleConfirmContact = async () => {
    if (!openedHistoryId) return;
    try {
      setIsConfirmingContact(true);
      await api.patch('/history/' + openedHistoryId + '/confirm-sent');
      setSendMsgModalOpen(false);
      setOpenedHistoryId(null);
      setWhatsAppUrl('');
      setWhatsAppWebUrl('');
      setPreparedMessage('');      fetchCustomers();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Não foi possível registrar o contato.');
    } finally {
      setIsConfirmingContact(false);
    }
  };

  // Renderizador de badge de vencimento
  const renderDueBadge = (dueDateStr: string) => {
    const diffDays = calculateDaysDifference(dueDateStr);

    if (diffDays < 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">
          <AlertTriangle className="w-3 h-3 text-rose-600" />
          Atrasado ({Math.abs(diffDays)}d)
        </span>
      );
    } else if (diffDays === 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
          <Clock className="w-3 h-3 text-amber-600" />
          Vence Hoje
        </span>
      );
    } else if (diffDays <= 3) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800">
          Em {diffDays} dias
        </span>
      );
    } else {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
          Em dia
        </span>
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Barra de Filtros e Busca */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          {/* Busca Textual */}
          <div className="relative flex-1">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </div>
            <input
              type="text"
              placeholder="Pesquisar por nome ou número com DDD..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white text-slate-800"
            />
            {search && (
              <button
                type="button"
                onClick={() => { setSearch(''); setPage(1); }}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 transition-colors"
                title="Limpar busca"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Filtros Selecionáveis */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Filtro de Vencimento */}
            <select
              value={dueFilter}
              onChange={(e) => { setDueFilter(e.target.value as any); setPage(1); }}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="ALL">Vencimento: Todos</option>
              <option value="OVERDUE">Apenas Vencidos</option>
              <option value="TODAY">Vence Hoje</option>
              <option value="TOMORROW">Vence Amanhã</option>
              <option value="UPCOMING_3">Próximos 3 dias</option>
              <option value="UPCOMING_7">Próximos 7 dias</option>
            </select>

            {/* Filtro de Status */}
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value as any); setPage(1); }}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="ALL">Status: Todos</option>
              <option value="ACTIVE">Ativos</option>
              <option value="INACTIVE">Inativos</option>
            </select>

            <select value={contactFilter} onChange={(e) => { setContactFilter(e.target.value as any); setPage(1); }} className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500" aria-label="Filtrar por situação do contato">
              <option value="ALL">Contato: Todos</option><option value="AWAITING">Aguardando contato</option><option value="SENT_TODAY">Contatados hoje</option>
            </select>

            {/* Botão Backup de Contatos */}
            <button
              onClick={() => setBackupModalOpen(true)}
              title="Exportar ou Importar Contatos"
              className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Database className="w-4 h-4 text-emerald-600" />
              <span>Backup / Importar</span>
            </button>

            {/* Botão Novo Cliente */}
            <button
              onClick={handleOpenCreate}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white text-xs font-bold rounded-xl shadow-xs flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Cliente</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tabela de Clientes */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
              <tr>
                <th className="px-5 py-3.5">Cliente</th>
                <th className="px-5 py-3.5">Telefone / WhatsApp</th>
                <th className="px-5 py-3.5">Vencimento</th>
                <th className="px-5 py-3.5">Valor / Recorrência</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                    <RotateCw className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-600" />
                    <span>Carregando lista de clientes...</span>
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                    <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p className="font-semibold text-slate-600">Nenhum cliente encontrado com os filtros aplicados.</p>
                  </td>
                </tr>
              ) : (
                customers.map((cust) => (
                  <tr key={cust.id} className="hover:bg-slate-50/80 transition-colors">
                    {/* Cliente */}
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-slate-800">{cust.name}</div>
                      {cust.notes && <div className="text-[11px] text-slate-400 truncate max-w-xs">{cust.notes}</div>}
                    </td>

                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-800">{cust.phone}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{cust.channel === 'OFFICIAL' ? 'Canal oficial · número 1' : cust.originNumber === 'TWO' ? 'Número 2 · backup manual' : cust.originNumber === 'ONE' ? 'Origem número 1 · canal manual' : 'Origem a confirmar · canal manual'}</div>
                      <div className={`text-[10px] mt-0.5 ${cust.optOutAt ? 'text-rose-700' : cust.optInAt ? 'text-emerald-700' : 'text-amber-700'}`}>{cust.optOutAt ? 'Opt-out · não enviar' : cust.optInAt ? 'Permissão oficial registrada' : 'Sem consentimento oficial'}</div>
                    </td>

                    {/* Vencimento e Badge */}
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-800">
                        {formatDateOnly(cust.dueDate)}
                      </div>
                      <div className="mt-1">
                        {renderDueBadge(cust.dueDate)}
                      </div>
                    </td>

                    {/* Valor e Recorrência */}
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-slate-800">
                        R$ {cust.amount ? Number(cust.amount).toFixed(2) : '0,00'}
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                        {cust.recurrence}
                      </span>
                    </td>

                    {/* Status Ativo/Inativo */}
                    <td className="px-5 py-3.5">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${
                        cust.status === 'ACTIVE' 
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/50' 
                          : 'bg-slate-100 text-slate-500'
                      }`}>
                        {cust.status === 'ACTIVE' ? 'Ativo' : 'Inativo'}
                      </span>
                    </td>

                    {/* Ações */}
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Botão de Destaque: Marcar como Pago */}
                        <button
                          onClick={() => handleOpenPay(cust)}
                          title="Marcar como Pago (Avançar Ciclo)"
                          className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Baixar</span>
                        </button>

                        {/* Enviar Mensagem Avulsa Agora */}
                        <button
                          onClick={() => handleOpenSendManual(cust)}
                          title="Abrir WhatsApp com mensagem pronta"
                          className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                        >
                          <Send className="w-4 h-4" />
                        </button>

                        {/* Detalhes / Histórico */}
                        <button
                          onClick={() => handleOpenDetails(cust)}
                          title="Ver Detalhes e Histórico"
                          className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {/* Editar */}
                        <button
                          onClick={() => handleOpenEdit(cust)}
                          title="Editar Cadastro"
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>

                        {/* Excluir */}
                        <button
                          onClick={() => handleDelete(cust)}
                          title="Excluir Cliente"
                          className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Rodapé e Paginação */}
        <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span>Mostrando <strong>{customers.length}</strong> de <strong>{totalCount}</strong> clientes</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="p-1 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-semibold text-slate-700">Página {page} de {totalPages || 1}</span>
            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="p-1 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Modal: Novo Cliente / Edição */}
      <Modal
        isOpen={createModalOpen || editModalOpen}
        onClose={() => { setCreateModalOpen(false); setEditModalOpen(false); }}
        title={createModalOpen ? 'Cadastrar Novo Cliente' : 'Editar Cliente'}
        maxWidth="lg"
      >
        <form onSubmit={createModalOpen ? handleCreateSubmit : handleEditSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nome Completo *</label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Ex: João da Silva"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone com DDD *</label>
              <input
                type="text"
                required
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="Ex: 5511999999999"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Data de Vencimento *</label>
              <input
                type="date"
                required
                value={formData.dueDate}
                onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Recorrência *</label>
              <select
                value={formData.recurrence}
                onChange={(e) => setFormData({ ...formData, recurrence: e.target.value as any })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="MENSAL">Mensal (+1 mês após pago)</option>
                <option value="TRIMESTRAL">Trimestral (+3 meses)</option>
                <option value="SEMESTRAL">Semestral (+6 meses)</option>
                <option value="ANUAL">Anual (+1 ano)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Valor da Mensalidade (R$)</label>
              <input
                type="number"
                step="0.01"
                value={formData.amount}
                onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                placeholder="Ex: 150.00"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>


          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Origem do contato</label>
              <select value={formData.originNumber} onChange={(e) => setFormData({ ...formData, originNumber: e.target.value as 'ONE' | 'TWO' | 'UNKNOWN' })} className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="UNKNOWN">A confirmar</option>
                <option value="ONE">Número 1 · chip/SMS</option>
                <option value="TWO">Número 2 · backup manual</option>
              </select>
              <p className="mt-1 text-[10px] text-slate-500">A origem registra de onde veio o cadastro. Ela não ativa envios nem migra o contato.</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Consentimento para mensagens oficiais</label>
              <select value={formData.consentAction} onChange={(e) => setFormData({ ...formData, consentAction: e.target.value as 'NONE' | 'OPT_IN' | 'OPT_OUT' })} className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="NONE">Não alterar</option>
                <option value="OPT_IN">Registrar permissão explícita</option>
                <option value="OPT_OUT">Registrar pedido para parar</option>
              </select>
            </div>
            {formData.consentAction !== 'NONE' && <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Como foi registrado? *</label>
              <input required value={formData.consentSource} onChange={(e) => setFormData({ ...formData, consentSource: e.target.value })} placeholder="Ex.: cliente autorizou por telefone em 18/12/2026" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              {formData.consentAction === 'OPT_IN' && <p className="mt-1 text-[10px] text-amber-800">Registre apenas uma autorização explícita já recebida. O cadastro/importação não cria consentimento automaticamente.</p>}
            </div>}
            {!createModalOpen && selectedCustomer && <div className="sm:col-span-2 text-[11px] text-slate-600">
              <span className="font-semibold">Canal atual:</span> {selectedCustomer.channel === 'OFFICIAL' ? 'Oficial (número 1)' : 'Manual'} · <span className="font-semibold">Migração:</span> {selectedCustomer.migrationStatus || 'não migrado'}
              {selectedCustomer.optOutAt ? <span className="ml-2 font-semibold text-rose-700">Opt-out registrado em {new Date(selectedCustomer.optOutAt).toLocaleDateString('pt-BR')}</span> : selectedCustomer.optInAt ? <span className="ml-2 text-emerald-700">Permissão explícita registrada em {new Date(selectedCustomer.optInAt).toLocaleDateString('pt-BR')}</span> : <span className="ml-2 font-semibold text-amber-700">Sem consentimento registrado</span>}
            </div>}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Mensagem Personalizada de Cobrança (Opcional)
            </label>
            <textarea
              rows={3}
              value={formData.customMessage}
              onChange={(e) => setFormData({ ...formData, customMessage: e.target.value })}
              placeholder="Deixe em branco para usar o modelo padrão das configurações, ou personalize usando: {nome}, {vencimento}, {valor}, {chave_pix}..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
            />
            <span className="text-[11px] text-slate-400">Variáveis disponíveis: {'{nome}'}, {'{primeiro_nome}'}, {'{vencimento}'}, {'{valor}'}, {'{chave_pix}'}, {'{link_pagamento}'}, {'{empresa}'}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status do Cliente</label>
              <select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="ACTIVE">Ativo (incluído nas listas de cobrança)</option>
                <option value="INACTIVE">Inativo (fora das listas de cobrança)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Observações Internas</label>
              <input
                type="text"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Ex: Plano Empresa, contato financeiro etc."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => { setCreateModalOpen(false); setEditModalOpen(false); }}
              className="px-4 py-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-semibold hover:bg-slate-200"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 shadow-xs"
            >
              {createModalOpen ? 'Cadastrar Cliente' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Marcar como Pago */}
      <Modal
        isOpen={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Confirmar Baixa de Pagamento"
        maxWidth="md"
      >
        <form onSubmit={handleConfirmPayment} className="space-y-4">
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200/60 text-xs text-emerald-900 space-y-1">
            <p className="font-bold text-sm text-emerald-950">{selectedCustomer?.name}</p>
            <p>Vencimento atual sendo quitado: <strong>{selectedCustomer ? formatDateOnly(selectedCustomer.dueDate) : ''}</strong></p>
            <p>Recorrência: <strong>{selectedCustomer?.recurrence}</strong></p>
            <p className="text-emerald-700 mt-2">
              ✓ Ao confirmar, a nova data de vencimento será calculada automaticamente e o ciclo de cobrança será reiniciado para evitar cobranças indevidas.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Valor Pago (R$) *</label>
            <input
              type="number"
              step="0.01"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Data do Pagamento *</label>
            <input
              type="date"
              required
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Observação do Pagamento</label>
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Ex: Pago via PIX"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setPayModalOpen(false)}
              className="px-4 py-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-semibold hover:bg-slate-200"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmittingPay}
              className="px-5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 shadow-xs disabled:opacity-60"
            >
              {isSubmittingPay ? 'Registrando...' : 'Confirmar e Avançar Vencimento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Contato manual pelo WhatsApp */}
      <Modal
        isOpen={sendMsgModalOpen}
        onClose={() => setSendMsgModalOpen(false)}
        title={"Contato WhatsApp: " + (selectedCustomer?.name || "")}
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 space-y-1">
            <p>Destino: <strong>{selectedCustomer?.phone}</strong></p>
            <p>O sistema apenas abre a conversa e preenche o texto. Você decide se deseja enviar.</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mensagem personalizada (opcional)</label>
            <textarea rows={5} value={manualMessageText} onChange={(e) => setManualMessageText(e.target.value)} placeholder="Deixe vazio para usar o modelo configurado." className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs" />
          </div>
          {openedHistoryId && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-3">
              <p className="text-xs font-semibold text-emerald-800">WhatsApp acionado. A mensagem ainda não foi considerada enviada.</p>
              {whatsAppWebUrl && <a href={whatsAppWebUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-emerald-700 underline">Se a nova aba não abriu, clique aqui para abrir o WhatsApp Web no navegador.</a>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => navigator.clipboard.writeText(preparedMessage)} className="px-3 py-2 bg-white border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-800">Copiar mensagem</button>
                <button type="button" onClick={handleConfirmContact} disabled={isConfirmingContact} className="px-3 py-2 bg-emerald-600 rounded-lg text-xs font-bold text-white disabled:opacity-60">{isConfirmingContact ? "Registrando..." : "Marcar contato como realizado"}</button>
              </div>
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setSendMsgModalOpen(false)} className="px-4 py-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-semibold">Fechar</button>
            <button type="button" onClick={handleOpenWhatsApp} disabled={isSendingManual} className="px-5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-60">
              <Send className="w-3.5 h-3.5" />
              {isSendingManual ? "Preparando..." : "Abrir WhatsApp"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Detalhes e Histórico Completo */}
      <Modal
        isOpen={detailsModalOpen}
        onClose={() => setDetailsModalOpen(false)}
        title={`Ficha do Cliente: ${selectedCustomer?.name || ''}`}
        maxWidth="xl"
      >
        {!customerDetails ? (
          <div className="py-12 text-center text-slate-400">
            <RotateCw className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-600" />
            <span>Carregando dados detalhados...</span>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Informações Gerais */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200/80 text-xs">
              <div>
                <span className="text-slate-400 block">Telefone</span>
                <span className="font-bold text-slate-800">{customerDetails.phone}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Vencimento Atual</span>
                <span className="font-bold text-slate-800">{formatDateOnly(customerDetails.dueDate)}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Recorrência</span>
                <span className="font-bold text-slate-800">{customerDetails.recurrence}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Valor</span>
                <span className="font-bold text-slate-800">R$ {customerDetails.amount ? Number(customerDetails.amount).toFixed(2) : '0,00'}</span>
              </div>
            </div>

            {/* Histórico de Pagamentos */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Histórico de Pagamentos Confirmados</h4>
              {customerDetails.payments?.length === 0 ? (
                <p className="text-xs text-slate-400 bg-white p-3 rounded-xl border border-slate-100">Nenhum pagamento registrado ainda.</p>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                  {customerDetails.payments?.map((p: any) => (
                    <div key={p.id} className="p-3 text-xs flex items-center justify-between">
                      <div>
                        <span className="font-bold text-emerald-700">R$ {Number(p.amount).toFixed(2)}</span>
                        <span className="text-slate-500 ml-2">Pago em: {formatDateOnly(p.paidAt)}</span>
                      </div>
                      <span className="text-slate-400 text-[11px] truncate max-w-xs">{p.notes}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Histórico de Mensagens Enviadas */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Histórico de Contatos WhatsApp</h4>
              {customerDetails.messages?.length === 0 ? (
                <p className="text-xs text-slate-400 bg-white p-3 rounded-xl border border-slate-100">Nenhum contato registrado ainda.</p>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-2">
                  {customerDetails.messages?.map((m: any) => (
                    <div key={m.id} className="p-3 bg-white border border-slate-200 rounded-xl text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-700">{m.stage}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          m.status === 'SENT' ? 'bg-emerald-100 text-emerald-800' : m.status === 'OPENED' ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {m.status === 'OPENED' ? 'WhatsApp acionado' : m.status === 'SENT' ? 'Contato realizado' : m.status}
                        </span>
                      </div>
                      <p className="text-slate-600 font-mono text-[11px] bg-slate-50 p-2 rounded-lg whitespace-pre-wrap">{m.message}</p>
                      <span className="text-[10px] text-slate-400 block">{new Date(m.createdAt).toLocaleString('pt-BR')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Backup de Contatos (Importar e Exportar) */}
      <Modal
        isOpen={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
        title="Backup de Contatos (Importar & Exportar)"
        maxWidth="2xl"
      >
        <ContactsBackupPanel
          onImportSuccess={fetchCustomers}
          compact
        />
      </Modal>
    </div>
  );
};

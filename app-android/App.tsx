import React, { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator, Alert, AppState, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable,
  SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, View
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import { apiRequest, clearConversationDraft, clearDeviceId, clearSession, getConversationDraft, getDeviceId, getServerUrl, getStoredSession, login, saveConversationDraft, saveDeviceId, setServerUrl } from './src/api';
import { CustomerManager, type ManagedCustomer as Customer } from './src/components/CustomerManager';
import { FinancePanel } from './src/components/FinancePanel';
import { MetaSettings } from './src/components/MetaSettings';
import { BillingSettings } from './src/components/BillingSettings';

type Tab = 'conversas' | 'chip1' | 'chip2' | 'relatorio' | 'configuracoes';
type Conversation = { id: string; phone: string; customer: { id: string; name: string; originNumber: string } | null; lastMessageAt: string | null; windowExpiresAt: string | null; windowOpen: boolean; unreadCount: number; lastMessage: { body: string | null; direction: string } | null };
type Message = { id: string; direction: 'INBOUND' | 'OUTBOUND'; kind: string; body: string | null; status: string; createdAt: string; mediaMimeType?: string | null };
type Template = { key: string; name: string; language: string; purpose: string; parameters: string[] };
type User = { id: string; name: string; email: string; role: string };
type Attachment = { uri: string; name: string; mimeType: string; size?: number };

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }) });
const money = (value: number | string | null) => value == null ? 'Valor não informado' : Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const date = (value: string | null | undefined) => value ? new Date(value).toLocaleDateString('pt-BR') : '—';
const monthKey = (value = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(value);
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}`;
};
const moveMonth = (value: string, offset: number) => {
  const [year, month] = value.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
};

export default function App() {
  const router = useRouter();
  const routeParams = useLocalSearchParams<{ tab?: string }>();
  const tab = (['conversas', 'chip1', 'chip2', 'relatorio', 'configuracoes'] as string[]).includes(routeParams.tab || '')
    ? routeParams.tab as Tab
    : 'conversas';
  const setTab = (value: Tab) => router.setParams({ tab: value });
  const [server, setServer] = useState('');
  const [serverDraft, setServerDraft] = useState('');
  const [serverSaved, setServerSaved] = useState(false);
  const [email, setEmail] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateKey, setTemplateKey] = useState('');
  const [templateParams, setTemplateParams] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [pendingRequestId, setPendingRequestId] = useState('');
  const [sendUncertain, setSendUncertain] = useState(false);
  const [preparedMediaId, setPreparedMediaId] = useState('');
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [notificationPermission, setNotificationPermission] = useState('verificando');
  const [serverConnection, setServerConnection] = useState('ainda não testada');
  const [pushServerStatus, setPushServerStatus] = useState<{ configured: boolean; activeDevices: number } | null>(null);
  const [report, setReport] = useState<any>(null);
  const [reportMonth, setReportMonth] = useState(monthKey());
  const [paymentSearch, setPaymentSearch] = useState('');
  const [backupContent, setBackupContent] = useState('');
  const [backupFile, setBackupFile] = useState('');
  const [backupPreview, setBackupPreview] = useState<any>(null);

  const activeTemplate = templates.find((item) => item.key === templateKey) || null;
  const fullName = useMemo(() => selected?.customer?.name || selected?.phone || 'Conversa', [selected]);

  const loadCustomers = async () => {
    const query = new URLSearchParams({ limit: '100', page: '1' });
    if (search.trim()) query.set('search', search.trim());
    query.set('page', '1');
    const response = await apiRequest<{ customers: Customer[]; pagination: { totalPages: number } }>(`/customers?${query.toString()}`);
    const pages = response.pagination?.totalPages || 1;
    if (pages > 1) {
      const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => {
        const pageQuery = new URLSearchParams(query); pageQuery.set('page', String(index + 2));
        return apiRequest<{ customers: Customer[] }>(`/customers?${pageQuery.toString()}`);
      }));
      setCustomers([...(response.customers || []), ...rest.flatMap((page) => page.customers || [])]);
    } else setCustomers(response.customers || []);
  };
  const loadConversations = async (): Promise<Conversation[]> => {
    const all: Conversation[] = [];
    let cursor = '';
    do {
      const query = new URLSearchParams({ limit: '50' });
      if (search.trim()) query.set('search', search.trim());
      if (cursor) query.set('cursor', cursor);
      const response = await apiRequest<{ conversations: Conversation[]; nextCursor: string | null }>(`/official/conversations?${query}`);
      all.push(...(response.conversations || []));
      cursor = response.nextCursor || '';
    } while (cursor);
    setConversations(all);
    return all;
  };
  const loadTemplates = async () => {
    try { const response = await apiRequest<{ templates: Template[] }>('/official/templates'); setTemplates(response.templates || []); }
    catch { setTemplates([]); }
  };
  const loadReport = async (month = reportMonth) => {
    const reportResponse = await apiRequest<any>(`/official/report?month=${month}`);
    setReport(reportResponse);
  };

  const loadSettingsStatus = async () => {
    try { const status = await apiRequest<{ configured: boolean; activeDevices: number }>('/devices/status'); setPushServerStatus(status); }
    catch { setPushServerStatus(null); }
    await checkServerConnection();
  };

  const checkServerConnection = async () => {
    setServerConnection('verificando…');
    try { await apiRequest('/health'); setServerConnection('conectado · API respondeu'); }
    catch (error: any) { setServerConnection(error.message || 'sem conexão'); }
  };

  const saveProfile = async () => {
    if (profileName.trim().length < 2 || !profileEmail.includes('@')) { setNotice('Informe um nome e e-mail válidos.'); return; }
    setBusy('profile'); setNotice('');
    try {
      await apiRequest('/auth/profile', { method: 'PUT', body: JSON.stringify({ name: profileName.trim(), email: profileEmail.trim() }) });
      await clearSession(); setUser(null); setSelected(null); setMessages([]); setEmail(profileEmail.trim());
      setNotice('Conta atualizada. Entre novamente com o novo e-mail; as sessões antigas foram encerradas.');
    } catch (error: any) { setNotice(error.message || 'Não foi possível atualizar os dados da conta.'); }
    finally { setBusy(''); }
  };

  const validatePushConfiguration = async () => {
    setBusy('validate-fcm'); setNotice('');
    try {
      const result = await apiRequest<{ configured: boolean; authenticationAccepted: boolean; validateOnly: boolean; status: string }>('/devices/validate', { method: 'POST', body: '{}' });
      setNotice(result.authenticationAccepted ? 'FCM validado com validate_only: nenhum alerta foi entregue.' : `FCM ainda não validado (${result.status}); nenhum alerta foi entregue.`);
      await loadSettingsStatus();
    } catch (error: any) { setNotice(error.message || 'Não foi possível validar a configuração FCM.'); }
    finally { setBusy(''); }
  };

  const registerPush = async () => {
    if (Platform.OS !== 'android') { setNotificationPermission('disponível apenas no Android'); return; }
    try {
      await Notifications.setNotificationChannelAsync('whatsapp_replies', { name: 'Respostas do WhatsApp', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 350, 200, 350], sound: 'default', lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE });
      let permission = await Notifications.getPermissionsAsync();
      if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) { setNotificationPermission('permissão negada'); setNotice('Notificações não autorizadas neste aparelho. Você ainda pode abrir as conversas no app.'); return; }
      const nativeToken = await Notifications.getDevicePushTokenAsync();
      if (typeof nativeToken.data !== 'string' || !nativeToken.data) { setNotificationPermission('token do aparelho indisponível'); return; }
      const response = await apiRequest<{ device: { id: string } }>('/devices', { method: 'POST', body: JSON.stringify({ token: nativeToken.data, platform: 'ANDROID' }) });
      await saveDeviceId(response.device.id);
      setNotificationPermission('registrado');
    } catch {
      setNotificationPermission('Firebase não configurado');
      setNotice('Alertas push indisponíveis. Firebase ainda não foi configurado neste app; as conversas continuam funcionando quando o app está aberto.');
    }
  };

  const refreshNotificationPermission = async () => {
    const permission = await Notifications.getPermissionsAsync();
    setNotificationPermission(permission.granted ? (await getDeviceId() ? 'registrado' : 'permitido, aguardando registro') : 'permissão negada');
  };

  const testPush = async () => {
    const deviceId = await getDeviceId();
    if (!deviceId) { setNotice('Este aparelho ainda não está registrado para receber alertas.'); return; }
    setBusy('test-push'); setNotice('');
    try { await apiRequest(`/devices/${deviceId}/test`, { method: 'POST' }); setNotice('Teste de alerta enviado. Confirme se chegou na central de notificações.'); }
    catch (error: any) { setNotice(error.message || 'Não foi possível enviar o teste de alerta.'); }
    finally { setBusy(''); }
  };

  const chooseAttachment = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/aac', 'audio/amr', 'audio/mpeg', 'audio/ogg', 'application/pdf', 'text/plain'],
        copyToCacheDirectory: true
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      if (!asset.mimeType || !asset.uri) { setNotice('O arquivo não informou um formato compatível.'); return; }
      if (asset.size && asset.size > 8 * 1024 * 1024) { setNotice('O arquivo precisa ter até 8 MiB.'); return; }
      const nextAttachment = { uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size };
      setAttachment(nextAttachment);
      setPreparedMediaId(''); setPendingRequestId('');
      if (user && selected) await saveConversationDraft(user.id, selected.id, { text: draft, attachment: nextAttachment });
    } catch (error: any) { setNotice(error.message || 'Não foi possível escolher o anexo.'); }
  };

  useEffect(() => {
    let responseSub: Notifications.EventSubscription | undefined;
    let receivedSub: Notifications.EventSubscription | undefined;
    const handleNotification = (response: Notifications.NotificationResponse) => {
      const data = response.notification.request.content.data as { conversationId?: string };
      if (data.conversationId) void openConversationById(data.conversationId);
    };
    responseSub = Notifications.addNotificationResponseReceivedListener(handleNotification);
    receivedSub = Notifications.addNotificationReceivedListener(() => { if (user) void loadConversations().catch(() => undefined); });
    void (async () => {
      try {
        const base = await getServerUrl(); setServer(base); setServerDraft(base);
        const session = await getStoredSession();
        if (session) {
          const response = await apiRequest<{ user: User }>('/auth/me');
          setUser(response.user); setProfileName(response.user.name); setProfileEmail(response.user.email); void registerPush();
          await Promise.all([loadCustomers(), loadConversations(), loadTemplates()]);
          await refreshNotificationPermission();
          const lastNotification = await Notifications.getLastNotificationResponseAsync();
          if (lastNotification) handleNotification(lastNotification);
        }
      } catch { await clearSession(); }
      finally { setLoading(false); }
    })();
    return () => { responseSub?.remove(); receivedSub?.remove(); };
  }, []);

  useEffect(() => { if (!user) return; void loadCustomers().catch(() => setNotice('Não foi possível atualizar os contatos.')); }, [search]);

  useEffect(() => {
    if (!user) return;
    const refresh = async () => {
      if (AppState.currentState !== 'active') return;
      try {
        if (tab === 'conversas' && selected) {
          const result = await apiRequest<{ messages: Message[]; windowOpen: boolean; windowExpiresAt: string | null }>(`/official/conversations/${selected.id}/messages?limit=100`);
          setMessages(result.messages || []);
          setSelected((current) => current?.id === selected.id ? { ...current, windowOpen: result.windowOpen, windowExpiresAt: result.windowExpiresAt } : current);
        }
        await loadConversations();
      } catch { /* A próxima rodada ou a atualização manual tentará novamente. */ }
    };
    const timer = setInterval(() => { void refresh(); }, 30_000);
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { clearInterval(timer); appState.remove(); };
  }, [user?.id, tab, selected?.id]);

  async function openConversationById(id: string) {
    setBusy('conversation'); setNotice('');
    try {
      const available = conversations.some((value) => value.id === id) ? conversations : await loadConversations();
      const item = available.find((value) => value.id === id);
      const result = await apiRequest<{ messages: Message[]; windowOpen: boolean; windowExpiresAt: string | null }>(`/official/conversations/${id}/messages?limit=100`);
      await apiRequest(`/official/conversations/${id}/read`, { method: 'PATCH', body: JSON.stringify({}) });
      const savedDraft = user ? await getConversationDraft(user.id, id) : { text: '' };
      setDraft(savedDraft.text || ''); setPendingRequestId(savedDraft.clientRequestId || ''); setSendUncertain(!!savedDraft.clientRequestId); setPreparedMediaId(savedDraft.mediaId || ''); setAttachment(savedDraft.attachment || null); setTemplateKey(savedDraft.templateKey || ''); setTemplateParams(savedDraft.templateParams || []);
      setSelected({ ...(item || { id, phone: '', customer: null, lastMessageAt: null, windowExpiresAt: null, unreadCount: 0, lastMessage: null }), windowOpen: result.windowOpen, windowExpiresAt: result.windowExpiresAt });
      setMessages(result.messages || []); setTab('conversas'); await loadConversations();
    } catch (error: any) { setNotice(error.message || 'Não foi possível abrir esta conversa.'); }
    finally { setBusy(''); }
  }

  const handleLogin = async () => {
    setBusy('login'); setNotice('');
    try {
      const session = await login(email.trim(), password);
      setUser(session.user); setProfileName(session.user.name); setProfileEmail(session.user.email); setPassword('');
      await Promise.all([registerPush(), loadCustomers(), loadConversations(), loadTemplates()]);
      setNotice(`Olá, ${session.user.name}.`);
    } catch (error: any) { setNotice(error.message || 'Não foi possível entrar.'); }
    finally { setBusy(''); }
  };

  const handleLogout = async () => {
    setBusy('logout');
    try {
      const deviceId = await getDeviceId();
      if (deviceId) await apiRequest(`/devices/${deviceId}`, { method: 'DELETE' });
      await apiRequest('/auth/mobile/logout', { method: 'POST' });
    } catch { /* A sessão será removida localmente de todo modo. */ }
    await clearSession(); await clearDeviceId(); setUser(null); setSelected(null); setMessages([]); setDraft(''); setAttachment(null); setPreparedMediaId(''); setPendingRequestId(''); setSendUncertain(false); setBusy('');
  };

  const openCustomer = async (customer: Customer) => {
    setBusy(customer.id); setNotice('');
    try {
      const response = await apiRequest<{ conversation: Conversation }>('/official/conversations', { method: 'POST', body: JSON.stringify({ customerId: customer.id }) });
      await loadConversations(); await openConversationById(response.conversation.id);
    } catch (error: any) { setNotice(error.message || 'Não foi possível abrir a conversa.'); }
    finally { setBusy(''); }
  };

  const migrateCustomer = async (customer: Customer) => {
    Alert.alert('Conversar pelo Chip 1?', `Se já existe uma conversa aberta com o Chip 1, ela será liberada para uma resposta normal. Caso contrário, a migração usa uma única vez o modelo aprovado “aviso_novo_numero”. Até a confirmação, o contato continua manual no Chip 2.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Continuar pelo Chip 1', onPress: () => { void (async () => {
        setBusy(customer.id); setNotice('');
        try {
          const result = await apiRequest<{ migration: { status: string }; message?: { id: string }; conversationId?: string; inWindow?: boolean }>(`/customers/${customer.id}/migrate`, { method: 'POST', body: JSON.stringify({}) });
          await Promise.all([loadCustomers(), loadConversations()]);
          if (result.inWindow && result.conversationId) await openConversationById(result.conversationId);
          else setNotice(result.message ? 'Apresentação encaminhada pelo Chip 1; o canal oficial será liberado após a confirmação.' : 'Migração já iniciada. Aguardando confirmação antes de abrir pelo Chip 1.');
        }
        catch (error: any) { setNotice(error.message || 'A migração não foi iniciada. Confira se o modelo foi aprovado.'); }
        finally { setBusy(''); }
      })(); } }
    ]);
  };

  const saveServerAddress = async () => {
    setBusy('server'); setServerSaved(false); setNotice('');
    try {
      await setServerUrl(serverDraft);
      setServer(serverDraft.trim().replace(/\/$/, ''));
      setServerSaved(true);
      setNotice('Endereço do servidor salvo com sucesso neste aparelho.');
    } catch (error: any) { setNotice(error.message || 'Não foi possível salvar o endereço.'); }
    finally { setBusy(''); }
  };

  const changePassword = async () => {
    if (newPassword !== confirmPassword) { setNotice('A confirmação da nova senha não confere.'); return; }
    setBusy('password'); setNotice('');
    try {
      await apiRequest('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
      await clearSession(); await clearDeviceId(); setUser(null); setSelected(null); setMessages([]);
      setPassword(''); setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      setNotice('Senha alterada. Entre novamente com a nova senha.');
    } catch (error: any) { setNotice(error.message || 'Não foi possível alterar a senha.'); }
    finally { setBusy(''); }
  };

  const markCustomerPaid = (customer: Customer) => {
    if (!customer.amount || Number(customer.amount) <= 0) { setNotice('Cadastre um valor positivo para este cliente antes de registrar o pagamento.'); return; }
    Alert.alert('Confirmar pagamento?', `Registrar ${money(customer.amount)} para ${customer.name}, no vencimento ${date(customer.dueDate)}? Esta ação avança o próximo ciclo.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Confirmar pagamento', onPress: () => { void (async () => {
        setBusy(`pay-${customer.id}`); setNotice('');
        try {
          const result = await apiRequest<{ duplicate?: boolean }>(`/payments/customer/${customer.id}/pay`, {
            method: 'POST', body: JSON.stringify({ amount: Number(customer.amount), paidAt: new Date().toISOString(), dueDateReference: customer.dueDate, notes: 'Pagamento registrado pelo app mobile.' })
          });
          setNotice(result.duplicate ? 'Este pagamento já estava registrado. Nenhum valor foi duplicado.' : `Pagamento de ${money(customer.amount)} registrado para ${customer.name}.`);
          await Promise.all([loadCustomers(), loadReport(reportMonth)]);
        } catch (error: any) { setNotice(error.message || 'Não foi possível registrar o pagamento.'); }
        finally { setBusy(''); }
      })(); } }
    ]);
  };

  const updateDraft = (value: string) => {
    setDraft(value);
    if (user && selected && !sendUncertain) {
      void saveConversationDraft(user.id, selected.id, { text: value, mediaId: preparedMediaId || undefined, clientRequestId: pendingRequestId || undefined, attachment: attachment || undefined });
    }
  };

  const chooseTemplate = (item: Template) => {
    const parameters = item.parameters.map(() => '');
    setTemplateKey(item.key); setTemplateParams(parameters); setPendingRequestId('');
    if (user && selected) void saveConversationDraft(user.id, selected.id, { text: draft, templateKey: item.key, templateParams: parameters });
  };

  const updateTemplateParameter = (index: number, value: string) => {
    const parameters = templateParams.map((entry, current) => current === index ? value : entry);
    setTemplateParams(parameters);
    if (user && selected && !sendUncertain) void saveConversationDraft(user.id, selected.id, { text: draft, templateKey: templateKey || undefined, templateParams: parameters });
  };

  const sendMessage = async () => {
    if (!selected) return;
    const freeText = !!selected.windowOpen;
    if (freeText && !draft.trim() && !attachment && !preparedMediaId) return;
    if (!freeText && attachment) { setNotice('Anexos só podem ser enviados durante a janela aberta de 24 horas.'); return; }
    if (!freeText && (!activeTemplate || templateParams.some((value) => !value.trim()))) { setNotice('Escolha um modelo aprovado e preencha todos os campos.'); return; }
    setBusy('send'); setNotice('');
    let requestSubmitted = false;
    try {
      const clientRequestId = pendingRequestId || `mobile:${user?.id}:${selected.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      setPendingRequestId(clientRequestId);
      if (user) await saveConversationDraft(user.id, selected.id, { text: draft, clientRequestId, mediaId: preparedMediaId || undefined, attachment: attachment || undefined, templateKey: templateKey || undefined, templateParams });
      let body: Record<string, unknown>;
      let mediaIdForDraft: string | undefined = preparedMediaId || undefined;
      if (!freeText) {
        body = { kind: 'TEMPLATE', clientRequestId, templateName: activeTemplate!.name, parameters: templateParams };
      } else if (attachment || preparedMediaId) {
        let mediaId = preparedMediaId;
        if (!mediaId && attachment) {
          const form = new FormData();
          form.append('file', { uri: attachment.uri, name: attachment.name, type: attachment.mimeType } as unknown as Blob);
          const uploaded = await apiRequest<{ mediaId: string }>('/official/media', { method: 'POST', body: form });
          mediaId = uploaded.mediaId; setPreparedMediaId(mediaId);
        }
        mediaIdForDraft = mediaId;
        body = { kind: 'MEDIA', clientRequestId, mediaId, caption: draft.trim() || undefined };
      } else {
        body = { kind: 'TEXT', clientRequestId, text: draft.trim() };
      }
      requestSubmitted = true; setSendUncertain(true);
      if (user) await saveConversationDraft(user.id, selected.id, { text: draft, clientRequestId, mediaId: mediaIdForDraft, attachment: attachment || undefined, templateKey: templateKey || undefined, templateParams });
      const response = await apiRequest<{ message: Message }>(`/official/conversations/${selected.id}/messages`, { method: 'POST', body: JSON.stringify(body) });
      if (response.message.status === 'UNKNOWN' || response.message.status === 'SENDING') {
        setMessages((prev) => [...prev.filter((item) => item.id !== response.message.id), response.message]);
        setNotice('A Meta não confirmou o envio. O rascunho ficou bloqueado contra edição para evitar uma segunda mensagem; aguarde a atualização do status.');
        return;
      }
      if (response.message.status === 'FAILED') {
        setMessages((prev) => [...prev.filter((item) => item.id !== response.message.id), response.message]);
        setPendingRequestId(''); setSendUncertain(false); setPreparedMediaId(''); setAttachment(null);
        if (user) await saveConversationDraft(user.id, selected.id, { text: draft });
        setNotice('A Meta recusou o envio. Confira o erro da mensagem antes de tentar novamente.');
        await loadConversations(); return;
      }
      setMessages((prev) => [...prev.filter((item) => item.id !== response.message.id), response.message]); setDraft(''); setTemplateKey(''); setAttachment(null); setPreparedMediaId(''); setPendingRequestId(''); setSendUncertain(false);
      if (user) await clearConversationDraft(user.id, selected.id);
      await loadConversations();
    } catch (error: any) {
      const uncertain = requestSubmitted && (!error.code || error.code === 'SEND_RESULT_UNKNOWN' || error.code === 'REQUEST_ID_REUSED');
      setSendUncertain(uncertain);
      if (!uncertain) { setPendingRequestId(''); setPreparedMediaId(''); }
      setNotice(error.message || 'Não foi possível confirmar o envio. O rascunho foi mantido para uma tentativa segura.');
    }
    finally { setBusy(''); }
  };

  const exportBackup = async (format: 'json' | 'csv') => {
    setBusy(`export-${format}`); setNotice('');
    try {
      const contents = await apiRequest<string>(`/customers/export?format=${format}`);
      const root = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!root) throw new Error('Armazenamento temporário não está disponível.');
      const fileUri = `${root}backup-contatos-${new Date().toISOString().slice(0, 10)}.${format}`;
      await FileSystem.writeAsStringAsync(fileUri, contents, { encoding: FileSystem.EncodingType.UTF8 });
      try {
        if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(fileUri, { mimeType: format === 'json' ? 'application/json' : 'text/csv', dialogTitle: 'Salvar ou compartilhar backup de todos os contatos' });
        else setNotice('O seletor de compartilhamento não está disponível neste aparelho.');
      } finally { await FileSystem.deleteAsync(fileUri, { idempotent: true }); }
    } catch (error: any) { setNotice(error.message || 'Não foi possível gerar o backup.'); }
    finally { setBusy(''); }
  };

  const chooseBackup = async () => {
    setBusy('import'); setNotice(''); setBackupPreview(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      const content = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
      const format = asset.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
      const preview = await apiRequest<any>('/customers/import/preview', { method: 'POST', body: JSON.stringify({ rawContent: content, format }) });
      setBackupContent(content); setBackupFile(asset.name); setBackupPreview(preview);
    } catch (error: any) { setNotice(error.message || 'Não foi possível ler ou conferir esse arquivo.'); }
    finally { setBusy(''); }
  };
  const importBackup = async () => {
    if (!backupContent) return;
    setBusy('import'); setNotice('');
    try {
      const format = backupFile.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
      const result = await apiRequest<any>('/customers/import', { method: 'POST', body: JSON.stringify({ rawContent: backupContent, format, duplicateMode: 'skip', assignMode: 'preserve' }) });
      setNotice(`Importação concluída: ${result.result.created} criados, ${result.result.skipped} ignorados, ${result.result.failed} com erro.`); setBackupContent(''); setBackupPreview(null); await loadCustomers();
    } catch (error: any) { setNotice(error.message || 'Não foi possível importar o backup.'); }
    finally { setBusy(''); }
  };

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color="#059669" /><Text style={styles.muted}>Carregando o app…</Text></View>;
  if (!user) return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" /><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.loginWrap}>
    <ScrollView contentContainerStyle={styles.loginCard} keyboardShouldPersistTaps="handled"><Text style={styles.brandMark}>CW</Text><Text style={styles.title}>Cobrança WhatsApp</Text><Text style={styles.muted}>Entre com sua conta para ver os contatos dos dois números.</Text>
      <Text style={styles.label}>Endereço do servidor (inclua /api)</Text><TextInput value={serverDraft} onChangeText={(value) => { setServerDraft(value); setServerSaved(false); }} autoCapitalize="none" keyboardType="url" placeholder="https://seu-dominio/api" style={styles.input} />
      <Pressable disabled={busy === 'server'} style={styles.secondaryButton} onPress={() => void saveServerAddress()}><Text style={styles.secondaryText}>{busy === 'server' ? 'Salvando…' : 'Salvar endereço do servidor'}</Text></Pressable>
      {serverSaved && <Text style={styles.successNotice}>✓ Endereço salvo com segurança neste aparelho.</Text>}
      <Text style={styles.label}>E-mail</Text><TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={styles.input} />
      <Text style={styles.label}>Senha</Text><TextInput value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" style={styles.input} />
      <Pressable disabled={busy === 'login'} onPress={() => void handleLogin()} style={styles.primaryButton}>{busy === 'login' ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Entrar</Text>}</Pressable>
      <Text style={styles.smallMuted}>Servidor: {server || 'ainda não configurado'}</Text>{notice ? <Text style={styles.notice}>{notice}</Text> : null}
    </ScrollView></KeyboardAvoidingView></SafeAreaView>;

  const tabLabels: [Tab, string][] = [['conversas', 'Conversas'], ['chip1', 'Chip 1'], ['chip2', 'Chip 2'], ['relatorio', 'Relatório'], ['configuracoes', 'Configurações']];
  const title = tabLabels.find(([key]) => key === tab)?.[1] || 'Conversas';
  const openPaymentCustomers: Customer[] = (report?.openCustomers || []).filter((customer: Customer) =>
    !paymentSearch.trim() || (customer.name + ' ' + customer.phone).toLowerCase().includes(paymentSearch.trim().toLowerCase())
  );

  return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" /><View style={styles.header}><View><Text style={styles.title}>{title}</Text><Text style={styles.muted}>{user.name} · {user.role === 'ADMIN' ? 'administrador' : 'operador'}</Text></View></View>
    {notice ? <Pressable onPress={() => setNotice('')} style={styles.noticeBox}><Text style={styles.notice}>{notice}</Text><Text style={styles.smallMuted}>Toque para fechar</Text></Pressable> : null}
    <View style={styles.tabs}>{tabLabels.map(([key, label]) => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => { setTab(key); if (key === 'relatorio') void loadReport(reportMonth).catch((error) => setNotice(error.message)); if (key === 'configuracoes') { void refreshNotificationPermission(); void loadSettingsStatus(); } if (key === 'conversas') void loadConversations().catch((error) => setNotice(error.message)); if (key === 'chip1' || key === 'chip2') void loadCustomers().catch((error) => setNotice(error.message)); }} style={[styles.tab, tab === key && styles.tabActive]}><Text numberOfLines={1} adjustsFontSizeToFit style={[styles.tabText, tab === key && styles.tabTextActive]}>{label}</Text></Pressable>)}</View>
    {(tab === 'chip1' || tab === 'chip2') && <CustomerManager origin={tab === 'chip1' ? 'ONE' : 'TWO'} customers={customers} busy={busy} onRefresh={loadCustomers} onOpen={(customer) => void openCustomer(customer)} onMigrate={migrateCustomer} onPaid={markCustomerPaid} onNotice={setNotice} />}

    {tab === 'conversas' && <View style={styles.conversationLayout}>
      {!selected ? <View style={styles.conversationLayout}><View style={styles.searchRow}><TextInput placeholder="Buscar conversa por nome ou telefone" value={search} onChangeText={setSearch} style={[styles.input, styles.searchInput]} /><Pressable onPress={() => void loadConversations()} style={styles.secondaryButton}><Text style={styles.secondaryText}>Buscar</Text></Pressable></View><FlatList data={conversations} keyExtractor={(item) => item.id} refreshing={busy === 'conversation'} onRefresh={() => void loadConversations()} ListEmptyComponent={<Text style={styles.empty}>Não há conversas no Chip 1.</Text>} renderItem={({ item }) => <Pressable onPress={() => void openConversationById(item.id)} style={styles.conversationRow}><View style={{ flex: 1 }}><Text style={styles.cardTitle}>{item.customer?.name || item.phone}</Text><Text numberOfLines={1} style={styles.muted}>{item.lastMessage?.body || 'Conversa iniciada'}</Text></View>{item.unreadCount > 0 && <Text style={styles.badge}>{item.unreadCount} nova(s)</Text>}</Pressable>} /></View> : <KeyboardAvoidingView style={styles.thread} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.threadHeader}><Pressable onPress={() => setSelected(null)}><Text style={styles.secondaryText}>‹ Conversas</Text></Pressable><Text style={styles.cardTitle}>{fullName}</Text><Text style={styles.smallMuted}>{selected.phone} · janela de 24h {selected.windowOpen ? 'aberta' : 'encerrada'}</Text></View>
        <ScrollView style={styles.messageList} contentContainerStyle={{ padding: 12 }}>{messages.map((message) => <View key={message.id} style={[styles.bubble, message.direction === 'OUTBOUND' ? styles.outgoing : styles.incoming]}><Text style={styles.bubbleText}>{message.body || `Mídia (${message.mediaMimeType || message.kind})`}</Text><Text style={styles.bubbleMeta}>{date(message.createdAt)} · {message.status}</Text></View>)}</ScrollView>
        {selected.windowOpen ? <><TextInput value={draft} onChangeText={updateDraft} editable={!sendUncertain && busy !== 'send'} multiline placeholder="Escreva uma resposta humana…" style={[styles.input, styles.replyBox]} /><View style={styles.row}><Pressable disabled={sendUncertain || !!busy} onPress={() => void chooseAttachment()} style={styles.secondaryButton}><Text style={styles.secondaryText}>Anexar foto ou arquivo</Text></Pressable>{attachment && <Text style={styles.smallMuted}>{attachment.name} · até 8 MiB</Text>}{preparedMediaId && !attachment && <Text style={styles.smallMuted}>Anexo pronto para reenvio seguro.</Text>}{attachment && <Pressable disabled={sendUncertain || !!busy} onPress={() => { setAttachment(null); setPreparedMediaId(''); setPendingRequestId(''); if (user && selected) void saveConversationDraft(user.id, selected.id, { text: draft }); }} style={styles.secondaryButton}><Text style={styles.secondaryText}>Remover anexo</Text></Pressable>}</View></> : <View style={{ padding: 10 }}><Text style={styles.smallMuted}>Janela encerrada. Escolha um modelo aprovado e preencha as variáveis.</Text><ScrollView horizontal><View style={styles.row}>{templates.map((item) => <Pressable key={item.key} disabled={sendUncertain || !!busy} onPress={() => chooseTemplate(item)} style={[styles.secondaryButton, templateKey === item.key && styles.selectedButton]}><Text style={styles.secondaryText}>{item.key}</Text></Pressable>)}</View></ScrollView>{activeTemplate?.parameters.map((parameter, index) => <TextInput key={`${activeTemplate.key}-${index}`} editable={!sendUncertain && busy !== 'send'} placeholder={parameter} value={templateParams[index] || ''} onChangeText={(value) => updateTemplateParameter(index, value)} style={styles.input} />)}{!templates.length && <Text style={styles.smallMuted}>Nenhum modelo aprovado está disponível.</Text>}</View>}
        {pendingRequestId ? <Text style={styles.smallMuted}>ID de envio mantido neste aparelho para evitar duplicação caso a conexão caia.</Text> : null}
        <Pressable disabled={!!busy} onPress={() => void sendMessage()} style={styles.primaryButton}><Text style={styles.primaryText}>{busy === 'send' ? 'Enviando…' : 'Enviar resposta humana'}</Text></Pressable>
      </KeyboardAvoidingView>}
    </View>}

    {tab === 'relatorio' && <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.monthPicker}><Pressable onPress={() => { const next = moveMonth(reportMonth, -1); setReportMonth(next); void loadReport(next).catch((error) => setNotice(error.message)); }} style={styles.monthButton}><Text style={styles.secondaryText}>‹</Text></Pressable><Text style={styles.sectionTitle}>{reportMonth}</Text><Pressable onPress={() => { const next = moveMonth(reportMonth, 1); setReportMonth(next); void loadReport(next).catch((error) => setNotice(error.message)); }} style={styles.monthButton}><Text style={styles.secondaryText}>›</Text></Pressable><Pressable onPress={() => void loadReport().catch((error) => setNotice(error.message))} style={styles.secondaryButton}><Text style={styles.secondaryText}>Atualizar</Text></Pressable></View>
      {report ? <><View style={styles.row}><View style={styles.metric}><Text style={styles.metricValue}>{report.payingCustomerCount ?? 0}</Text><Text style={styles.smallMuted}>clientes pagantes</Text></View><View style={styles.metric}><Text adjustsFontSizeToFit numberOfLines={1} style={styles.metricValue}>{money(report.paidAmount ?? 0)}</Text><Text style={styles.smallMuted}>recebido</Text></View><View style={styles.metric}><Text style={styles.metricValue}>{report.paidCount ?? 0}</Text><Text style={styles.smallMuted}>pagamentos</Text></View></View><Text style={styles.smallMuted}>Soma direta da tabela payments no período, alinhada ao financeiro.</Text>
        <Text style={styles.sectionTitle}>Vencem hoje ({report.dueToday?.length || 0})</Text>{report.dueToday?.length ? report.dueToday.map((customer: Customer) => <View key={customer.id} style={styles.card}><Text style={styles.cardTitle}>{customer.name}</Text><Text style={styles.muted}>{money(customer.amount)} · {customer.phone}</Text><Pressable disabled={!!busy} onPress={() => markCustomerPaid(customer)} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>{busy === 'pay-' + customer.id ? 'Registrando…' : 'Marcar como pago'}</Text></Pressable></View>) : <Text style={styles.smallMuted}>Nenhum vencimento para hoje.</Text>}
        <Text style={styles.sectionTitle}>Vencidos ({report.overdueCustomers?.length || 0})</Text>{report.overdueCustomers?.length ? report.overdueCustomers.map((customer: Customer) => <View key={customer.id} style={styles.card}><Text style={styles.cardTitle}>{customer.name}</Text><Text style={styles.muted}>{date(customer.dueDate)} · {money(customer.amount)} · {customer.phone}</Text><Pressable disabled={!!busy} onPress={() => markCustomerPaid(customer)} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>{busy === 'pay-' + customer.id ? 'Registrando…' : 'Marcar como pago'}</Text></Pressable></View>) : <Text style={styles.smallMuted}>Nenhum vencimento atrasado.</Text>}
        <Text style={styles.sectionTitle}>Pagamentos do período ({report.paidPayments?.length || 0})</Text>{report.paidPayments?.map((payment: any) => <View key={payment.id} style={styles.card}><Text style={styles.cardTitle}>{payment.customer?.name || 'Cliente'}</Text><Text style={styles.muted}>{money(payment.amount)} · {date(payment.paidAt)}</Text><Text style={styles.smallMuted}>Registrado por {payment.recordedBy?.name || 'painel ou registro anterior'}</Text></View>)}
        <Text style={styles.sectionTitle}>Registrar pagamento</Text><TextInput placeholder="Buscar cliente pelo nome ou telefone" value={paymentSearch} onChangeText={setPaymentSearch} style={styles.input} />{openPaymentCustomers.map((customer) => <View key={customer.id} style={styles.card}><Text style={styles.cardTitle}>{customer.name}</Text><Text style={styles.muted}>Vence {date(customer.dueDate)} · {money(customer.amount)}</Text><Pressable disabled={!!busy} onPress={() => markCustomerPaid(customer)} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>{busy === 'pay-' + customer.id ? 'Registrando…' : 'Marcar como pago'}</Text></Pressable></View>)}<FinancePanel period={reportMonth} onNotice={setNotice} /></> : <Text style={styles.empty}>Carregando relatório…</Text>}
    </ScrollView>}

    {tab === 'configuracoes' && <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.sectionTitle}>Servidor e conta</Text>
      <View style={styles.card}><Text style={styles.cardTitle}>{user.name}</Text><Text style={styles.muted}>{user.email} · perfil {user.role}</Text>
        <Text style={styles.label}>Endereço do servidor (inclua /api)</Text><TextInput value={serverDraft} onChangeText={(value) => { setServerDraft(value); setServerSaved(false); }} autoCapitalize="none" keyboardType="url" placeholder="https://seu-dominio/api" style={styles.input} />
        <View style={styles.row}><Pressable disabled={busy === 'server'} onPress={() => void saveServerAddress()} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>{busy === 'server' ? 'Salvando…' : 'Salvar endereço'}</Text></Pressable><Pressable onPress={() => void checkServerConnection()} style={styles.secondaryButton}><Text style={styles.secondaryText}>Testar conexão</Text></Pressable></View>
        {serverSaved && <Text style={styles.successNotice}>✓ Endereço salvo com sucesso neste aparelho.</Text>}<Text style={styles.smallMuted}>Servidor: {server || 'não configurado'} · {serverConnection}</Text>
      </View>
      <View style={styles.card}><Text style={styles.cardTitle}>Dados da conta</Text><Text style={styles.label}>Nome</Text><TextInput value={profileName} onChangeText={setProfileName} style={styles.input} /><Text style={styles.label}>E-mail de acesso</Text><TextInput value={profileEmail} onChangeText={setProfileEmail} autoCapitalize="none" keyboardType="email-address" style={styles.input} /><Pressable disabled={busy === 'profile'} onPress={() => void saveProfile()} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>{busy === 'profile' ? 'Salvando…' : 'Salvar nome e e-mail'}</Text></Pressable><Text style={styles.smallMuted}>Por segurança, a alteração encerra as sessões e pede novo login.</Text></View>
      <View style={styles.card}><Text style={styles.cardTitle}>Trocar senha</Text><TextInput value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry placeholder="Senha atual" style={styles.input} /><TextInput value={newPassword} onChangeText={setNewPassword} secureTextEntry placeholder="Nova senha (mínimo 12 caracteres)" style={styles.input} /><TextInput value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry placeholder="Confirmar nova senha" style={styles.input} /><Pressable disabled={!!busy || !currentPassword || newPassword.length < 12} onPress={() => void changePassword()} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>{busy === 'password' ? 'Alterando…' : 'Alterar senha'}</Text></Pressable></View>
      <View style={styles.row}><Pressable onPress={() => void handleLogout()} style={styles.secondaryButton}><Text style={styles.secondaryText}>Sair / trocar conta</Text></Pressable></View>
      <Text style={styles.sectionTitle}>Backup de contatos</Text><View style={styles.card}><Text style={styles.cardTitle}>JSON e Excel/CSV</Text><Text style={styles.smallMuted}>JSON reimportável ou Excel (.CSV); a importação mostra prévia e deduplica antes de gravar.</Text><View style={styles.row}><Pressable disabled={!!busy} onPress={() => void exportBackup('json')} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>{busy === 'export-json' ? 'Gerando…' : 'Exportar JSON'}</Text></Pressable><Pressable disabled={!!busy} onPress={() => void exportBackup('csv')} style={styles.secondaryButton}><Text style={styles.secondaryText}>{busy === 'export-csv' ? 'Gerando…' : 'Exportar Excel/CSV'}</Text></Pressable></View><Pressable disabled={!!busy} onPress={() => void chooseBackup()} style={styles.secondaryButton}><Text style={styles.secondaryText}>{busy === 'import' ? 'Conferindo…' : 'Importar backup'}</Text></Pressable>{backupPreview && <View style={styles.preview}><Text style={styles.cardTitle}>{backupFile} · {backupPreview.total} registro(s)</Text><Text style={styles.smallMuted}>Criar: {backupPreview.create} · atualizar: {backupPreview.update} · ignorar: {backupPreview.skip} · conflito/erro: {backupPreview.conflict + backupPreview.invalid}</Text><Pressable onPress={() => void importBackup()} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>Importar após conferência</Text></Pressable></View>}</View>
      <Text style={styles.sectionTitle}>Alertas, push e saúde do app</Text><View style={styles.card}><Text style={styles.cardTitle}>Android: Firebase configurado no pacote</Text><Text style={styles.muted}>Permissão: {notificationPermission}</Text><Text style={styles.smallMuted}>FCM no servidor: {pushServerStatus?.configured ? 'configurado' : 'não configurado'} · aparelhos registrados nesta conta: {pushServerStatus?.activeDevices ?? '—'}</Text><Text style={styles.smallMuted}>O canal de resposta usa prioridade alta, som e vibração. O Android controla tela cheia e otimização de bateria.</Text></View>
      <View style={styles.row}><Pressable onPress={() => void registerPush()} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>Verificar notificações</Text></Pressable><Pressable onPress={() => void Linking.openSettings()} style={styles.secondaryButton}><Text style={styles.secondaryText}>Ajustes Android</Text></Pressable></View>
      <View style={styles.card}><Text style={styles.cardTitle}>Validar FCM sem alertar clientes</Text><Text style={styles.smallMuted}>Usa validate_only com token sintético; nenhuma notificação é entregue.</Text><Pressable disabled={!!busy} onPress={() => void validatePushConfiguration()} style={styles.primaryButtonSmall}><Text style={styles.primaryText}>{busy === 'validate-fcm' ? 'Validando…' : 'Validar FCM sem entrega'}</Text></Pressable><Pressable disabled={!!busy} onPress={() => void testPush()} style={styles.secondaryButton}><Text style={styles.secondaryText}>{busy === 'test-push' ? 'Enviando…' : 'Testar alerta neste aparelho'}</Text></Pressable></View>
      <BillingSettings />
      <Text style={styles.sectionTitle}>Integração oficial</Text><MetaSettings role={user.role} onNotice={setNotice} />
      <View style={styles.card}><Text style={styles.cardTitle}>Backup do banco e manutenção</Text><Text style={styles.smallMuted}>Restaurar PostgreSQL, criar backups integrais, alterar containers e operar a VPS permanecem restritos ao painel/operador do servidor: são comandos de infraestrutura e podem substituir dados. Esta decisão não limita o backup/importação de contatos JSON/Excel/CSV disponível acima.</Text></View>
    </ScrollView>}
    <View style={styles.footer}><Text style={styles.smallMuted}>Respostas são sempre humanas. O app não responde clientes automaticamente.</Text></View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' }, center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#f8fafc' },
  loginWrap: { flex: 1, justifyContent: 'center' }, loginCard: { padding: 24, gap: 12 }, brandMark: { width: 56, height: 56, borderRadius: 18, overflow: 'hidden', textAlign: 'center', textAlignVertical: 'center', fontSize: 20, fontWeight: '800', color: 'white', backgroundColor: '#059669', paddingTop: 16 },
  title: { color: '#0f172a', fontSize: 21, fontWeight: '800' }, muted: { color: '#64748b', fontSize: 13, marginTop: 3 }, smallMuted: { color: '#64748b', fontSize: 11, marginTop: 4 }, label: { color: '#334155', fontSize: 12, fontWeight: '700', marginTop: 8 }, input: { minHeight: 44, borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: '#0f172a', backgroundColor: 'white', fontSize: 14 },
  primaryButton: { alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 12, backgroundColor: '#059669', marginTop: 8, paddingHorizontal: 16 }, primaryButtonSmall: { alignItems: 'center', justifyContent: 'center', minHeight: 40, borderRadius: 11, backgroundColor: '#059669', paddingHorizontal: 13, marginTop: 8 }, primaryText: { color: 'white', fontWeight: '800', fontSize: 13 }, secondaryButton: { alignItems: 'center', justifyContent: 'center', minHeight: 42, borderRadius: 11, paddingHorizontal: 12, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: 'white', marginTop: 8 }, secondaryText: { color: '#334155', fontWeight: '700', fontSize: 12 },
  header: { paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderColor: '#e2e8f0', backgroundColor: 'white' }, logout: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, backgroundColor: '#f1f5f9' }, notice: { color: '#7c2d12', fontSize: 12, lineHeight: 18 }, noticeBox: { margin: 10, padding: 10, borderRadius: 12, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa' }, successNotice: { color: '#047857', fontSize: 12, fontWeight: '700', paddingVertical: 6 }, tabs: { flexDirection: 'row', padding: 4, gap: 2, backgroundColor: 'white' }, tab: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 3, paddingVertical: 10, borderRadius: 8 }, tabActive: { backgroundColor: '#d1fae5' }, tabText: { color: '#64748b', fontSize: 10, fontWeight: '700' }, tabTextActive: { color: '#047857' }, content: { padding: 12, gap: 10, paddingBottom: 24 }, searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' }, searchInput: { flex: 1 }, row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, monthPicker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, monthButton: { minWidth: 38, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: 'white', borderWidth: 1, borderColor: '#cbd5e1' }, sectionTitle: { color: '#0f172a', fontWeight: '800', fontSize: 16, marginTop: 10 }, card: { borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: 'white', padding: 13, gap: 4 }, cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 }, cardTitle: { color: '#0f172a', fontSize: 14, fontWeight: '800' }, cardLine: { color: '#334155', fontSize: 12, marginTop: 4 }, badge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5, overflow: 'hidden', backgroundColor: '#ecfdf5', color: '#047857', fontSize: 10, fontWeight: '800' }, preview: { borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#fde68a', backgroundColor: '#fffbeb', gap: 6 },
  conversationLayout: { flex: 1 }, conversationRow: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderColor: '#e2e8f0', backgroundColor: 'white' }, empty: { padding: 28, textAlign: 'center', color: '#64748b' }, thread: { flex: 1, padding: 10 }, threadHeader: { padding: 8, gap: 4, borderBottomWidth: 1, borderColor: '#e2e8f0' }, messageList: { flex: 1, marginVertical: 6, borderRadius: 12, backgroundColor: '#f1f5f9' }, bubble: { maxWidth: '88%', padding: 10, borderRadius: 12, marginBottom: 8 }, outgoing: { alignSelf: 'flex-end', backgroundColor: '#d1fae5' }, incoming: { alignSelf: 'flex-start', backgroundColor: 'white' }, bubbleText: { color: '#0f172a', fontSize: 13 }, bubbleMeta: { color: '#64748b', fontSize: 9, textAlign: 'right', marginTop: 5 }, replyBox: { minHeight: 72, textAlignVertical: 'top' }, selectedButton: { borderColor: '#059669', backgroundColor: '#ecfdf5' }, metric: { flex: 1, padding: 12, borderRadius: 12, alignItems: 'center', backgroundColor: 'white', borderWidth: 1, borderColor: '#e2e8f0' }, metricValue: { color: '#047857', fontSize: 20, fontWeight: '800' }, footer: { padding: 10, alignItems: 'center', backgroundColor: 'white', borderTopWidth: 1, borderColor: '#e2e8f0' }
});

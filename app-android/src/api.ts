import * as SecureStore from 'expo-secure-store';

const SERVER_KEY = 'cobranca.mobile.server';
const ACCESS_KEY = 'cobranca.mobile.access';
const REFRESH_KEY = 'cobranca.mobile.refresh';
const DEVICE_KEY = 'cobranca.mobile.device';
const DRAFT_PREFIX = 'cobranca.mobile.draft.';
const configuredDefault = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '') || '';

export type MobileUser = { id: string; name: string; email: string; role: string };
export type Session = { accessToken: string; refreshToken: string; expiresIn: number; user: MobileUser };

export async function getServerUrl(): Promise<string> {
  return (await SecureStore.getItemAsync(SERVER_KEY)) || configuredDefault;
}

export async function setServerUrl(value: string): Promise<void> {
  const parsed = new URL(value.trim());
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash || !parsed.pathname.replace(/\/$/, '').endsWith('/api')) {
    throw new Error('Informe o endereço HTTPS completo do sistema, terminando em /api.');
  }
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '10.0.2.2'].includes(parsed.hostname)) {
    throw new Error('O endereço do servidor precisa usar HTTPS.');
  }
  await SecureStore.setItemAsync(SERVER_KEY, value.trim().replace(/\/$/, ''));
}

export async function getStoredSession(): Promise<{ accessToken: string; refreshToken: string } | null> {
  const accessToken = await SecureStore.getItemAsync(ACCESS_KEY);
  const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY);
  return accessToken && refreshToken ? { accessToken, refreshToken } : null;
}

export async function saveSession(session: Pick<Session, 'accessToken' | 'refreshToken'>): Promise<void> {
  await SecureStore.setItemAsync(ACCESS_KEY, session.accessToken);
  await SecureStore.setItemAsync(REFRESH_KEY, session.refreshToken);
}

export async function clearSession(): Promise<void> {
  await Promise.all([SecureStore.deleteItemAsync(ACCESS_KEY), SecureStore.deleteItemAsync(REFRESH_KEY)]);
}

export async function saveDeviceId(id: string): Promise<void> { await SecureStore.setItemAsync(DEVICE_KEY, id); }
export async function getDeviceId(): Promise<string | null> { return SecureStore.getItemAsync(DEVICE_KEY); }
export async function clearDeviceId(): Promise<void> { await SecureStore.deleteItemAsync(DEVICE_KEY); }

export type ConversationDraft = { text: string; clientRequestId?: string; mediaId?: string; attachment?: { uri: string; name: string; mimeType: string; size?: number }; templateKey?: string; templateParams?: string[] };
const draftKey = (userId: string, conversationId: string) => `${DRAFT_PREFIX}${encodeURIComponent(userId)}.${encodeURIComponent(conversationId)}`;
export async function getConversationDraft(userId: string, conversationId: string): Promise<ConversationDraft> {
  const stored = await SecureStore.getItemAsync(draftKey(userId, conversationId));
  if (!stored) return { text: '' };
  try { return JSON.parse(stored) as ConversationDraft; } catch { return { text: '' }; }
}
export async function saveConversationDraft(userId: string, conversationId: string, draft: ConversationDraft): Promise<void> {
  await SecureStore.setItemAsync(draftKey(userId, conversationId), JSON.stringify(draft));
}
export async function clearConversationDraft(userId: string, conversationId: string): Promise<void> {
  await SecureStore.deleteItemAsync(draftKey(userId, conversationId));
}

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY);
  const base = await getServerUrl();
  if (!refreshToken || !base) return null;
  const response = await fetch(`${base}/auth/mobile/refresh`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken })
  });
  if (!response.ok) { await clearSession(); return null; }
  const next = await response.json() as Session;
  await saveSession(next);
  return next.accessToken;
}

export async function apiRequest<T = any>(path: string, options: RequestInit = {}, allowRefresh = true): Promise<T> {
  const base = await getServerUrl();
  if (!base) throw new Error('Configure o endereço HTTPS do servidor antes de entrar.');
  let accessToken = await SecureStore.getItemAsync(ACCESS_KEY);
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  let response = await fetch(`${base}${path}`, { ...options, headers });
  if (response.status === 401 && allowRefresh && !path.includes('/auth/mobile/')) {
    accessToken = await refreshAccessToken();
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
      response = await fetch(`${base}${path}`, { ...options, headers });
    }
  }
  if (!response.ok) {
    let body: { error?: string; code?: string } = {};
    try { body = await response.json() as typeof body; } catch { /* no response body */ }
    const error = new Error(body.error || `Não foi possível concluir a operação (${response.status}).`);
    Object.assign(error, { status: response.status, code: body.code });
    throw error;
  }
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) return response.json() as Promise<T>;
  return response.text() as Promise<T>;
}

export async function login(email: string, password: string): Promise<Session> {
  const base = await getServerUrl();
  if (!base) throw new Error('Informe primeiro o endereço HTTPS do servidor.');
  const response = await fetch(`${base}/auth/mobile/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password })
  });
  const body = await response.json() as Session & { error?: string };
  if (!response.ok) throw new Error(body.error || 'E-mail ou senha inválidos.');
  await saveSession(body);
  return body;
}

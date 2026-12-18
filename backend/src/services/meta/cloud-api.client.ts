import { randomUUID } from 'node:crypto';
import { config } from '../../config/index.js';

export interface MetaTemplateComponent {
  type: 'body' | 'header' | 'button';
  parameters: Array<{ type: 'text'; text: string }>;
}

export interface MetaSendResult {
  messageId: string;
  recipientId?: string;
}

export interface MetaConnectionResult {
  displayNumber: string | null;
  verifiedName: string | null;
  templates: Array<{ name: string; language: string; status: string; category: string }>;
  associated: boolean;
  registered: boolean;
  numberStatus: string | null;
}

export interface MetaMediaDetails {
  id: string;
  url: string;
  mimeType: string;
  fileSize?: number;
}

export class MetaApiError extends Error {
  constructor(
    public readonly code: number | null,
    public readonly subcode: number | null,
    public readonly transient: boolean,
    public readonly retryAfterSeconds: number | null,
    public readonly userMessage: string,
    options: { ambiguous?: boolean; safeToRetry?: boolean } = {}
  ) {
    super(userMessage);
    this.name = 'MetaApiError';
    this.ambiguous = options.ambiguous === true;
    this.safeToRetry = options.safeToRetry === true;
  }

  public readonly ambiguous: boolean;
  public readonly safeToRetry: boolean;
}

export interface MetaCloudClient {
  testConnection(phoneNumberId: string, wabaId: string): Promise<MetaConnectionResult>;
  sendTemplate(phoneNumberId: string, to: string, name: string, language: string, components?: MetaTemplateComponent[]): Promise<MetaSendResult>;
  sendText(phoneNumberId: string, to: string, text: string): Promise<MetaSendResult>;
  sendMedia(phoneNumberId: string, to: string, mediaId: string, mimeType: string, caption?: string): Promise<MetaSendResult>;
  uploadMedia(phoneNumberId: string, mimeType: string, bytes: Uint8Array, fileName: string): Promise<{ mediaId: string }>;
  markAsRead(phoneNumberId: string, messageId: string): Promise<void>;
  getMediaDetails(mediaId: string): Promise<MetaMediaDetails>;
  downloadMedia(url: string, maxBytes?: number): Promise<Uint8Array>;
}

interface GraphResponse<T> {
  data?: T;
  error?: { code?: number; error_subcode?: number; is_transient?: boolean; error_user_msg?: string };
  messages?: Array<{ id?: string; message_status?: string }>;
  contacts?: Array<{ wa_id?: string }>;
  id?: string;
  url?: string;
  mime_type?: string;
  file_size?: number;
  display_phone_number?: string;
  verified_name?: string;
  name?: string;
  language?: string;
  status?: string;
  code_verification_status?: string;
  platform_type?: string;
  category?: string;
  paging?: { cursors?: { after?: string }; next?: string };
}

function friendlyGraphError(code: number | null, userMessage?: string): string {
  if (code === 190) return 'O token Meta foi recusado ou expirou. Atualize-o no painel.';
  if (code === 10 || code === 200) return 'O token não tem permissão para consultar essa conta. Confira os acessos na Meta.';
  if (code === 100) return 'A Meta recusou um identificador ou parâmetro. Confira os IDs e o idioma do template.';
  if (code === 4 || code === 17 || code === 32 || code === 613) return 'A Meta limitou as consultas. Aguarde e tente novamente.';
  if (userMessage && /permission|access/i.test(userMessage)) return 'O token não tem permissão para consultar essa conta. Confira os acessos na Meta.';
  return 'A Meta não concluiu a solicitação. Confira os dados e tente novamente.';
}

export class GraphCloudApiClient implements MetaCloudClient {
  private readonly baseUrl: string;

  constructor(
    private readonly accessToken: string,
    version = config.metaGraphVersion,
    private readonly fetcher: typeof fetch = fetch
  ) {
    if (!accessToken) throw new Error('Token de acesso Meta não configurado.');
    if (!/^v\d+\.\d+$/.test(version)) throw new Error('Versão Graph API inválida.');
    this.baseUrl = `https://graph.facebook.com/${version}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<GraphResponse<T>> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.baseUrl}/${path.replace(/^\//, '')}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          ...(init.headers || {})
        },
        signal: AbortSignal.timeout(15_000)
      });
    } catch {
      throw new MetaApiError(null, null, true, null, 'Não foi possível conectar à Meta. Verifique a internet e tente novamente.', { ambiguous: true });
    }

    let data: GraphResponse<T> = {};
    try { data = await response.json() as GraphResponse<T>; } catch { /* corpo ausente */ }
    if (!response.ok || data.error) {
      const code = data.error?.code ?? null;
      const retryHeader = response.headers.get('retry-after');
      const retryAfter = retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader) : null;
      throw new MetaApiError(
        code,
        data.error?.error_subcode ?? null,
        data.error?.is_transient === true || response.status === 429 || response.status >= 500,
        retryAfter,
        friendlyGraphError(code, data.error?.error_user_msg),
        { safeToRetry: response.status === 429 || (response.status >= 500 && Boolean(data.error)) }
      );
    }
    return data;
  }

  async testConnection(phoneNumberId: string, wabaId: string): Promise<MetaConnectionResult> {
    const number = await this.request<never>(`${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name,status,code_verification_status,platform_type`);
    const phoneQuery = new URLSearchParams({ fields: 'id,display_phone_number,verified_name,status', limit: '100' });
    let phonePage = await this.request<Array<{ id: string; display_phone_number?: string; verified_name?: string; status?: string }>>(`${encodeURIComponent(wabaId)}/phone_numbers?${phoneQuery}`);
    let associated = false;
    for (let page = 0; page < 20 && phonePage.data; page++) {
      if (phonePage.data.some((item) => item.id === phoneNumberId)) associated = true;
      const after = phonePage.paging?.cursors?.after;
      if (!after || associated) break;
      const nextQuery = new URLSearchParams({ fields: 'id,display_phone_number,verified_name,status', limit: '100', after });
      phonePage = await this.request(`${encodeURIComponent(wabaId)}/phone_numbers?${nextQuery}`);
    }
    if (!associated) throw new MetaApiError(100, null, false, null, 'O ID do número informado não está associado à WABA selecionada. Confira os dois IDs no Gerenciador do WhatsApp.');
    await this.request(`${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile`);

    const templateMap = new Map<string, { name: string; language: string; status: string; category: string }>();
    let templatePage = await this.request<Array<{ name: string; language: string; status: string; category: string }>>(
      `${encodeURIComponent(wabaId)}/message_templates?${new URLSearchParams({ fields: 'name,language,status,category', limit: '100' })}`
    );
    for (let page = 0; page < 20 && templatePage.data; page++) {
      templatePage.data.forEach((item) => templateMap.set(`${item.name}:${item.language}`, item));
      const after = templatePage.paging?.cursors?.after;
      if (!after) break;
      const nextQuery = new URLSearchParams({ fields: 'name,language,status,category', limit: '100', after });
      templatePage = await this.request(`${encodeURIComponent(wabaId)}/message_templates?${nextQuery}`);
    }
    return {
      displayNumber: number.display_phone_number ?? null,
      verifiedName: number.verified_name ?? null,
      associated,
      registered: true,
      numberStatus: number.status ?? null,
      templates: [...templateMap.values()].map((item) => ({
        name: item.name, language: item.language, status: item.status, category: item.category
      }))
    };
  }

  private async send(phoneNumberId: string, payload: Record<string, unknown>): Promise<MetaSendResult> {
    const response = await this.request<never>(`${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload })
    });
    const message = response.messages?.[0];
    if (!message?.id) throw new MetaApiError(null, null, false, null, 'A Meta não confirmou o recebimento da mensagem.', { ambiguous: true });
    return { messageId: message.id, recipientId: response.contacts?.[0]?.wa_id };
  }

  sendTemplate(phoneNumberId: string, to: string, name: string, language: string, components: MetaTemplateComponent[] = []) {
    return this.send(phoneNumberId, {
      to, type: 'template', template: { name, language: { code: language }, ...(components.length ? { components } : {}) }
    });
  }

  sendText(phoneNumberId: string, to: string, text: string) {
    return this.send(phoneNumberId, { to, type: 'text', text: { preview_url: false, body: text } });
  }

  sendMedia(phoneNumberId: string, to: string, mediaId: string, mimeType: string, caption?: string) {
    const type = mimeType.startsWith('image/') ? 'image'
      : mimeType.startsWith('video/') ? 'video'
        : mimeType.startsWith('audio/') ? 'audio'
          : mimeType === 'application/pdf' || mimeType === 'text/plain' ? 'document' : null;
    if (!type) throw new Error('Tipo de arquivo não permitido para envio.');
    const content: Record<string, unknown> = { id: mediaId };
    if (caption && (type === 'image' || type === 'video' || type === 'document')) content.caption = caption;
    return this.send(phoneNumberId, { to, type, [type]: content });
  }

  async uploadMedia(phoneNumberId: string, mimeType: string, bytes: Uint8Array, fileName: string): Promise<{ mediaId: string }> {
    const form = new FormData();
    form.set('messaging_product', 'whatsapp');
    form.set('type', mimeType);
    form.set('file', new Blob([new Uint8Array(bytes)], { type: mimeType }), fileName);
    const response = await this.request<never>(`${encodeURIComponent(phoneNumberId)}/media`, { method: 'POST', body: form });
    if (!response.id) throw new MetaApiError(null, null, false, null, 'A Meta não confirmou o recebimento do arquivo.');
    return { mediaId: response.id };
  }

  async markAsRead(phoneNumberId: string, messageId: string): Promise<void> {
    await this.request<never>(`${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: messageId })
    });
  }

  async getMediaDetails(mediaId: string): Promise<MetaMediaDetails> {
    const response = await this.request<never>(`${encodeURIComponent(mediaId)}?fields=url,mime_type,file_size`);
    if (!response.id || !response.url || !response.mime_type) {
      throw new MetaApiError(null, null, false, null, 'A Meta não retornou os dados desse arquivo.');
    }
    return { id: response.id, url: response.url, mimeType: response.mime_type, fileSize: response.file_size };
  }

  async downloadMedia(url: string, maxBytes = 8 * 1024 * 1024): Promise<Uint8Array> {
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new Error('Endereço de mídia inválido.'); }
    const trustedHost = ['fbsbx.com', 'fbcdn.net'].some((domain) => parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`));
    if (parsed.protocol !== 'https:' || !trustedHost || (parsed.port && parsed.port !== '443') || parsed.username || parsed.password) {
      throw new Error('A Meta retornou um endereço de mídia não permitido.');
    }
    let response: Response;
    try {
      response = await this.fetcher(parsed.toString(), {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        signal: AbortSignal.timeout(20_000), redirect: 'error'
      });
    } catch {
      throw new MetaApiError(null, null, true, null, 'Não foi possível baixar o arquivo da Meta.');
    }
    if (!response.ok) throw new MetaApiError(response.status, null, response.status === 429 || response.status >= 500, null, 'A Meta não permitiu baixar o arquivo.');
    const declaredSize = Number(response.headers.get('content-length') || 0);
    if (declaredSize > maxBytes) throw new Error('O arquivo excede o limite permitido.');
    if (!response.body) throw new MetaApiError(null, null, true, null, 'A Meta não retornou o conteúdo do arquivo.');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('O arquivo excede o limite permitido.');
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }
}

export class MockMetaCloudApiClient implements MetaCloudClient {
  readonly calls: Array<{ operation: string; payload?: unknown }> = [];

  async testConnection(): Promise<MetaConnectionResult> {
    this.calls.push({ operation: 'testConnection' });
    return { displayNumber: '+55 11 99999-0000', verifiedName: 'Conta de teste', templates: [], associated: true, registered: true, numberStatus: 'CONNECTED' };
  }

  async sendTemplate(_id: string, to: string, name: string, language: string, components: MetaTemplateComponent[] = []) {
    this.calls.push({ operation: 'sendTemplate', payload: { to, name, language, components } });
    return { messageId: `wamid.mock.${randomUUID()}`, recipientId: to };
  }

  async sendText(_id: string, to: string, text: string) {
    this.calls.push({ operation: 'sendText', payload: { to, text } });
    return { messageId: `wamid.mock.${randomUUID()}`, recipientId: to };
  }

  async sendMedia(_id: string, to: string, mediaId: string, mimeType: string, caption?: string) {
    this.calls.push({ operation: 'sendMedia', payload: { to, mediaId, mimeType, caption } });
    return { messageId: `wamid.mock.${randomUUID()}`, recipientId: to };
  }

  async uploadMedia(_id: string, mimeType: string, bytes: Uint8Array, fileName: string) {
    this.calls.push({ operation: 'uploadMedia', payload: { mimeType, size: bytes.byteLength, fileName } });
    return { mediaId: `media.mock.${randomUUID()}` };
  }

  async markAsRead(_id: string, messageId: string) {
    this.calls.push({ operation: 'markAsRead', payload: { messageId } });
  }

  async getMediaDetails(mediaId: string): Promise<MetaMediaDetails> {
    this.calls.push({ operation: 'getMediaDetails', payload: { mediaId } });
    return { id: mediaId, url: 'https://mock.invalid/media', mimeType: 'image/jpeg', fileSize: 1 };
  }

  async downloadMedia(url: string): Promise<Uint8Array> {
    this.calls.push({ operation: 'downloadMedia', payload: { url } });
    return new Uint8Array([1, 2, 3]);
  }
}

export function createMetaCloudClient(accessToken: string, transport = config.metaTransport, version = config.metaGraphVersion): MetaCloudClient {
  if (transport === 'mock') return new MockMetaCloudApiClient();
  if (transport !== 'live') throw new Error('Transporte da Meta inválido.');
  return new GraphCloudApiClient(accessToken, version);
}

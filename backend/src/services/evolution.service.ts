import axios, { AxiosInstance } from 'axios';
import { config } from '../config/index.js';
import { EvolutionConnectResponse, EvolutionConnectionStateResponse } from '../types/index.js';

class EvolutionService {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: config.evolutionApiUrl,
      headers: {
        'apikey': config.evolutionApiKey,
        'Content-Type': 'application/json'
      },
      timeout: 20000
    });
  }

  /**
   * Cria uma nova instância no Evolution API
   */
  async createInstance(instanceName: string): Promise<any> {
    try {
      const response = await this.client.post('/instance/create', {
        instanceName,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS'
      });
      return response.data;
    } catch (error: any) {
      console.error(`[Evolution API] Erro ao criar instância ${instanceName}:`, error.response?.data || error.message);
      // Se já existir, não interrompe
      if (error.response?.status === 403 || error.response?.data?.response?.message?.includes('already exists')) {
        return { message: 'Instância já existe na Evolution API' };
      }
      throw new Error(`Falha ao criar instância no WhatsApp: ${error.response?.data?.message || error.message}`);
    }
  }

  /**
   * Conecta a instância e retorna o QR Code em Base64
   */
  async connectInstance(instanceName: string): Promise<EvolutionConnectResponse> {
    try {
      const response = await this.client.get(`/instance/connect/${instanceName}`);
      return response.data;
    } catch (error: any) {
      console.error(`[Evolution API] Erro ao conectar instância ${instanceName}:`, error.response?.data || error.message);
      throw new Error(`Falha ao obter QR Code de conexão: ${error.response?.data?.message || error.message}`);
    }
  }

  /**
   * Consulta o estado da conexão da instância (open, close, connecting)
   */
  async getConnectionState(instanceName: string): Promise<'open' | 'close' | 'connecting'> {
    try {
      const response = await this.client.get<EvolutionConnectionStateResponse>(`/instance/connectionState/${instanceName}`);
      return response.data?.instance?.state || 'close';
    } catch (error: any) {
      console.warn(`[Evolution API] Instância ${instanceName} pode estar offline ou não inicializada:`, error.message);
      return 'close';
    }
  }

  /**
   * Normaliza o telefone para envio no WhatsApp
   * Detecta números brasileiros (com ou sem 55) e números internacionais (EUA +1, Paraguai +595, etc.)
   */
  normalizePhoneForSending(phone: string): string {
    let clean = String(phone || '').replace(/\D/g, '');

    // Caso A: Número dos EUA que recebeu o DDI 55 indevidamente
    // (ex: 5519145369612 -> tamanho 13, começa com 551 e o 5º dígito NÃO é 9).
    if (clean.length === 13 && clean.startsWith('551') && clean[4] !== '9') {
      clean = clean.slice(2);
    }

    // Caso B: Número dos EUA/Canadá de 11 dígitos iniciando com 1 e área válida (3º dígito não é 9)
    if (clean.length === 11 && clean.startsWith('1') && clean[2] !== '9') {
      return clean;
    }

    // Caso C: Número internacional que já possui DDI
    if (clean.length >= 11 && !clean.startsWith('55')) {
      // Se for Brasil sem DDI (11 dígitos, 3º dígito = 9: ex: 11988887777 ou 41987036434)
      if (clean.length === 11 && clean[2] === '9') {
        return `55${clean}`;
      }
      return clean;
    }

    // Caso D: Número nacional sem DDI de 10 dígitos (DDD + 8 dígitos, ex: 1188887777 ou 4187036434)
    if (clean.length === 10 && !clean.startsWith('55')) {
      return `55${clean}`;
    }

    return clean;
  }

  /**
   * Extrai e formata a mensagem de erro retornada pela Evolution API em texto legível
   */
  private parseEvolutionError(error: any, phone: string): string {
    const data = error.response?.data;
    if (!data) return error.message || 'Falha na comunicação com o WhatsApp.';

    const messagePayload = data.response?.message || data.message;

    if (Array.isArray(messagePayload)) {
      const first = messagePayload[0];
      if (first && typeof first === 'object') {
        if (first.exists === false) {
          return `O número ${phone} não está registrado no WhatsApp ou não existe.`;
        }
        return first.message || first.error || JSON.stringify(first);
      }
      if (typeof first === 'string') {
        return messagePayload.join(', ');
      }
    }

    if (messagePayload && typeof messagePayload === 'object') {
      if (messagePayload.exists === false) {
        return `O número ${phone} não está registrado no WhatsApp ou não existe.`;
      }
      return messagePayload.message || messagePayload.error || JSON.stringify(messagePayload);
    }

    if (typeof messagePayload === 'string') {
      return messagePayload;
    }

    return data.error || error.message || 'Falha ao processar envio de mensagem.';
  }

  /**
   * Envia uma mensagem de texto simples
   */
  async sendTextMessage(instanceName: string, phone: string, text: string): Promise<any> {
    const cleanPhone = this.normalizePhoneForSending(phone);

    try {
      const response = await this.client.post(`/message/sendText/${instanceName}`, {
        number: cleanPhone,
        text: text,
        delay: 1200
      });
      return response.data;
    } catch (error: any) {
      console.error(`[Evolution API] Erro ao enviar mensagem para ${cleanPhone} via ${instanceName}:`, error.response?.data || error.message);

      // Tentar formato alternativo se a API acusar número inexistente
      const respData = error.response?.data;
      const firstMsg = respData?.response?.message?.[0] || respData?.message?.[0] || respData?.response?.message;
      const isNotExists = firstMsg?.exists === false;

      if (isNotExists) {
        // Alternativa 1: se tinha 55 na frente de um número que pode ser EUA (+1)
        if (cleanPhone.startsWith('551') && cleanPhone.length === 13) {
          const usCandidate = cleanPhone.slice(2);
          try {
            console.log(`[Evolution API] Tentando formato internacional alternativo: ${usCandidate}`);
            const retryRes = await this.client.post(`/message/sendText/${instanceName}`, {
              number: usCandidate,
              text: text,
              delay: 1200
            });
            return retryRes.data;
          } catch {
            // segue para tratamento de erro
          }
        }

        // Alternativa 2: Brasil 12 dígitos sem o 9º dígito -> tentar com 9º dígito
        if (cleanPhone.startsWith('55') && cleanPhone.length === 12) {
          const withNine = `${cleanPhone.slice(0, 4)}9${cleanPhone.slice(4)}`;
          try {
            console.log(`[Evolution API] Tentando formato com 9º dígito: ${withNine}`);
            const retryRes = await this.client.post(`/message/sendText/${instanceName}`, {
              number: withNine,
              text: text,
              delay: 1200
            });
            return retryRes.data;
          } catch {
            // segue para tratamento de erro
          }
        }
      }

      const parsedError = this.parseEvolutionError(error, cleanPhone);
      throw new Error(`Erro ao enviar mensagem: ${parsedError}`);
    }
  }

  /**
   * Desconecta a sessão do WhatsApp (Logout)
   */
  async logoutInstance(instanceName: string): Promise<any> {
    try {
      const response = await this.client.delete(`/instance/logout/${instanceName}`);
      return response.data;
    } catch (error: any) {
      console.warn(`[Evolution API] Falha no logout da instância ${instanceName}:`, error.response?.data || error.message);
      return null;
    }
  }

  /**
   * Exclui a instância permanentemente da Evolution API
   */
  async deleteInstance(instanceName: string): Promise<any> {
    try {
      const response = await this.client.delete(`/instance/delete/${instanceName}`);
      return response.data;
    } catch (error: any) {
      console.warn(`[Evolution API] Falha ao deletar instância ${instanceName}:`, error.response?.data || error.message);
      return null;
    }
  }

  /**
   * Reinicia a instância
   */
  async restartInstance(instanceName: string): Promise<any> {
    try {
      const response = await this.client.put(`/instance/restart/${instanceName}`);
      return response.data;
    } catch (error: any) {
      console.warn(`[Evolution API] Falha ao reiniciar instância ${instanceName}:`, error.response?.data || error.message);
      return null;
    }
  }
}

export const evolutionService = new EvolutionService();

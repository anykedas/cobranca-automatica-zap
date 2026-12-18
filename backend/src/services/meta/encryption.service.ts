import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from '../../config/index.js';

export interface EncryptedSecret {
  ciphertext: string;
  nonce: string;
  tag: string;
  keyVersion: number;
}

export interface EncryptedSecretRecord extends EncryptedSecret {
  accountId: string;
  type: string;
}

export class MetaEncryptionError extends Error {
  constructor(message = 'A chave de criptografia da integração Meta está ausente ou inválida.') {
    super(message);
    this.name = 'MetaEncryptionError';
  }
}

function decodeKey(value: string): Buffer {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) throw new MetaEncryptionError();
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) throw new MetaEncryptionError();
  return key;
}

export function encryptionKeyForVersion(version: number): Buffer {
  if (version === config.metaConfigKeyVersion && config.metaConfigKey) {
    return decodeKey(config.metaConfigKey);
  }
  if (version === config.metaConfigKeyPreviousVersion && config.metaConfigKeyPrevious) {
    return decodeKey(config.metaConfigKeyPrevious);
  }
  throw new MetaEncryptionError();
}

export function encryptMetaSecret(value: string, accountId: string, type: string, keyOverride?: Buffer): EncryptedSecret {
  if (!value || !accountId || !type) throw new MetaEncryptionError('O segredo e seu contexto são obrigatórios.');
  const version = config.metaConfigKeyVersion;
  const key = keyOverride ?? encryptionKeyForVersion(version);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(`cobranca-whatsapp:meta:v1:${accountId}:${type}`, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    nonce: nonce.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    keyVersion: version
  };
}

export function decryptMetaSecret(record: EncryptedSecretRecord, keyOverride?: Buffer): string {
  try {
    const key = keyOverride ?? encryptionKeyForVersion(record.keyVersion);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.nonce, 'base64'));
    decipher.setAAD(Buffer.from(`cobranca-whatsapp:meta:v1:${record.accountId}:${record.type}`, 'utf8'));
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext, 'base64')),
      decipher.final()
    ]).toString('utf8');
  } catch {
    throw new MetaEncryptionError('Não foi possível descriptografar os dados da integração Meta. Confira a chave no servidor.');
  }
}

export function maskSecret(value: string | undefined | null): string | null {
  if (!value) return null;
  return value.length <= 4 ? '••••' : `••••••${value.slice(-4)}`;
}

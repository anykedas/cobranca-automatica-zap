import { Request } from 'express';

export interface AuthUserPayload {
  userId: string;
  email: string;
  role: string;
  sessionId?: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUserPayload;
}

export type RecurrenceType = 'MENSAL' | 'TRIMESTRAL' | 'SEMESTRAL' | 'ANUAL';
export type CustomerStatus = 'ACTIVE' | 'INACTIVE';
export type InstanceStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'ERROR';
export type MessageStatus = 'PENDING' | 'OPENED' | 'SENT' | 'DELIVERED' | 'FAILED' | 'CANCELLED';
export type BillingStage = 'BEFORE_DUE' | 'ON_DUE' | 'AFTER_DUE' | 'MANUAL';

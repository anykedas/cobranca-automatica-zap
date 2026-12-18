export interface MetaTemplateDefinition {
  name: string;
  language: string;
  category: 'UTILITY';
  purpose: string;
  parameters: string[];
  approved: boolean;
}

export const DEFAULT_META_TEMPLATES: Record<string, MetaTemplateDefinition> = {
  lembrete_vencimento: {
    name: 'lembrete_vencimento', language: 'pt_BR', category: 'UTILITY',
    purpose: 'Lembrete de fatura com vencimento amanhã.',
    parameters: ['nome', 'valor', 'vencimento'], approved: false
  },
  aviso_vencido: {
    name: 'aviso_vencido', language: 'pt_BR', category: 'UTILITY',
    purpose: 'Aviso de fatura própria vencida ontem.',
    parameters: ['nome', 'valor', 'vencimento', 'pix', 'link_pagamento'], approved: false
  },
  retomada_contato: {
    name: 'retomada_contato', language: 'pt_BR', category: 'UTILITY',
    purpose: 'Continuação de atendimento de fatura iniciado pelo cliente.',
    parameters: ['nome', 'assunto'], approved: false
  },
  aviso_novo_numero: {
    name: 'aviso_novo_numero', language: 'pt_BR', category: 'UTILITY',
    purpose: 'Apresentação individual do canal oficial ao contato já existente.',
    parameters: ['nome', 'empresa'], approved: false
  }
};

export function validateTemplateName(name: string): boolean {
  return /^[a-z][a-z0-9_]{1,511}$/.test(name);
}

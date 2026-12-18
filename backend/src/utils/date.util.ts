/**
 * Utilitários de manipulação e normalização de datas
 * Previne inconsistências de fuso horário (ex.: UTC vs Brasília UTC-3)
 */

/**
 * Normaliza qualquer formato de entrada de data (YYYY-MM-DD, DD/MM/YYYY, ISO string ou Date)
 * para um objeto Date cravado ao meio-dia UTC (12:00:00.000Z).
 *
 * No fuso horário de Brasília (UTC-3), 12:00:00 UTC equivale a 09:00:00 da manhã do MESMO dia.
 * Isso impede que a data recue para o dia anterior ao salvar no banco ou renderizar no navegador.
 */
function createNoonUtc(year: number, month: number, day: number): Date {
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error('Data inválida');
  }
  return date;
}

/** Mês civil de São Paulo como intervalo [início, fim), para relatórios consistentes. */
export function saoPauloMonthRange(year: number, month: number): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(year, month - 1, 1, 3)),
    end: new Date(Date.UTC(year, month, 1, 3))
  };
}

export function normalizeDateToNoonUtc(val: string | Date | null | undefined): Date {
  if (!val) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return createNoonUtc(yyyy, Number(mm), Number(dd));
  }

  if (val instanceof Date) {
    if (isNaN(val.getTime())) throw new Error('Data inválida');
    const yyyy = val.getUTCFullYear();
    const mm = String(val.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(val.getUTCDate()).padStart(2, '0');
    return createNoonUtc(yyyy, Number(mm), Number(dd));
  }

  const raw = String(val).trim();

  // Caso DD/MM/YYYY
  const brMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (brMatch) {
    const [, d, m, y] = brMatch;
    return createNoonUtc(Number(y), Number(m), Number(d));
  }

  // Caso YYYY-MM-DD ou YYYY-MM-DDTHH:mm:ss...
  const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return createNoonUtc(Number(y), Number(m), Number(d));
  }

  const d = new Date(raw);
  if (!isNaN(d.getTime())) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return createNoonUtc(yyyy, Number(mm), Number(dd));
  }

  throw new Error(`Data inválida: "${raw}"`);
}

/**
 * Formata um objeto Date ou string de data para DD/MM/YYYY sem sofrer efeito de fuso horário
 */
export function formatDateToBr(val: string | Date | null | undefined): string {
  if (!val) return '-';
  if (typeof val === 'string') {
    const isoMatch = val.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }
  }
  const d = new Date(val);
  if (isNaN(d.getTime())) return '-';
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

/**
 * Resolve uma data de pagamento (`paidAt`) evitando que strings YYYY-MM-DD sejam salvas
 * como 00:00:00Z (o que no fuso America/Sao_Paulo recua para 21:00 do dia anterior e
 * pode jogar pagamentos do dia 1 para o mês anterior).
 * - Se não houver valor ou a data informada for o dia de hoje no servidor, usa o instante atual (`new Date()`).
 * - Para datas retroativas/específicas, normaliza para 12:00:00Z do mesmo dia.
 */
export function resolvePaidAtDate(val?: string | Date | null): Date {
  const now = new Date();
  if (!val) return now;

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return now;

    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed) && !trimmed.endsWith('T00:00:00.000Z')) {
      const parsed = new Date(trimmed);
      if (!isNaN(parsed.getTime())) return parsed;
    }

    const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const isoDatePart = brMatch
      ? `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`
      : trimmed.slice(0, 10);

    if (isoDatePart === todayLocal) {
      return now;
    }
  }

  return normalizeDateToNoonUtc(val);
}

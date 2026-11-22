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
export function normalizeDateToNoonUtc(val: string | Date | null | undefined): Date {
  if (!val) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return new Date(`${yyyy}-${mm}-${dd}T12:00:00.000Z`);
  }

  if (val instanceof Date) {
    if (isNaN(val.getTime())) throw new Error('Data inválida');
    const yyyy = val.getUTCFullYear();
    const mm = String(val.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(val.getUTCDate()).padStart(2, '0');
    return new Date(`${yyyy}-${mm}-${dd}T12:00:00.000Z`);
  }

  const raw = String(val).trim();

  // Caso DD/MM/YYYY
  const brMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (brMatch) {
    const [, d, m, y] = brMatch;
    return new Date(`${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T12:00:00.000Z`);
  }

  // Caso YYYY-MM-DD ou YYYY-MM-DDTHH:mm:ss...
  const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return new Date(`${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T12:00:00.000Z`);
  }

  const d = new Date(raw);
  if (!isNaN(d.getTime())) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return new Date(`${yyyy}-${mm}-${dd}T12:00:00.000Z`);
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

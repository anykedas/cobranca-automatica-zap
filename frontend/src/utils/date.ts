/**
 * Utilitários de manipulação e formatação de datas no frontend
 * Imunes a variações de fuso horário (ex.: UTC vs Brasília UTC-3)
 */

/**
 * Formata qualquer data (string YYYY-MM-DD, ISO string ou Date) para DD/MM/YYYY.
 * Não converte para o horário local se for string de data, evitando o recuo de 1 dia.
 */
export function formatDateOnly(dateVal: string | Date | null | undefined): string {
  if (!dateVal) return '-';

  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    // Se já estiver no formato DD/MM/YYYY
    const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (brMatch) return brMatch[0];

    // Se estiver no formato YYYY-MM-DD ou YYYY-MM-DDT...
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      const [, y, m, d] = isoMatch;
      return `${d}/${m}/${y}`;
    }
  }

  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return '-';

  // Usar UTC como salvaguarda
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Converte qualquer data para o valor aceito em <input type="date"> (YYYY-MM-DD).
 */
export function toDateInputValue(dateVal: string | Date | null | undefined): string {
  if (!dateVal) return '';

  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) return isoMatch[1];

    const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (brMatch) {
      const [, d, m, y] = brMatch;
      return `${y}-${m}-${d}`;
    }
  }

  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return '';

  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${year}-${month}-${day}`;
}

/**
 * Calcula a diferença em dias corridos entre o vencimento e hoje (meia-noite local a meia-noite local)
 * Positivo: faltam X dias
 * Zero: vence hoje
 * Negativo: atrasado há X dias
 */
export function calculateDaysDifference(dueDateVal: string | Date | null | undefined): number {
  if (!dueDateVal) return 0;

  let y: number, m: number, d: number;

  if (typeof dueDateVal === 'string') {
    const isoMatch = dueDateVal.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      y = Number(isoMatch[1]);
      m = Number(isoMatch[2]) - 1;
      d = Number(isoMatch[3]);
    } else {
      const parsed = new Date(dueDateVal);
      y = parsed.getUTCFullYear();
      m = parsed.getUTCMonth();
      d = parsed.getUTCDate();
    }
  } else {
    const parsed = new Date(dueDateVal);
    y = parsed.getUTCFullYear();
    m = parsed.getUTCMonth();
    d = parsed.getUTCDate();
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(y, m, d).getTime();

  return Math.round((targetStart - todayStart) / (1000 * 60 * 60 * 24));
}

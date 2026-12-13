import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatDateToBr,
  normalizeDateToNoonUtc,
  resolvePaidAtDate
} from '../src/utils/date.util.js';

test('normaliza data ISO sem deslocar o dia', () => {
  assert.equal(normalizeDateToNoonUtc('2026-12-12').toISOString(), '2026-12-12T12:00:00.000Z');
});

test('normaliza data brasileira DD/MM/YYYY', () => {
  assert.equal(normalizeDateToNoonUtc('12/12/2026').toISOString(), '2026-12-12T12:00:00.000Z');
});

test('rejeita datas de calendário impossíveis', () => {
  assert.throws(() => normalizeDateToNoonUtc('31/02/2026'), /Data inválida/);
  assert.throws(() => normalizeDateToNoonUtc('2026-13-01'), /Data inválida/);
});

test('formata data ISO sem deslocamento de fuso', () => {
  assert.equal(formatDateToBr('2026-12-12T00:00:00.000Z'), '12/12/2026');
});

test('normaliza pagamentos retroativos ao meio-dia UTC', () => {
  assert.equal(resolvePaidAtDate('2026-01-15').toISOString(), '2026-01-15T12:00:00.000Z');
});
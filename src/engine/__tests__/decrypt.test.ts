import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import * as XLSX from '@e965/xlsx';
import { decryptXlsx, isEncrypted, PasswordError } from '../decrypt';

const buf = () => { const b = readFileSync(new URL('./fixtures/cifrado.xlsx', import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

test('descifra un libro protegido (cifrado Agile, AES-256/SHA-512) y rechaza una contraseña incorrecta', async () => {
  const data = buf();
  expect(isEncrypted(data)).toBe(true);
  await expect(decryptXlsx(data, 'otra')).rejects.toBeInstanceOf(PasswordError);
  const wb = XLSX.read(await decryptXlsx(data, 'prueba-1234'), { type: 'array' });
  expect(wb.Sheets.Prueba.B2.v).toBe(123.45);
}, 60000);

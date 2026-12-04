// Descifrado local de libros de Excel protegidos con contraseña (cifrado «Agile», MS-OFFCRYPTO 2.3.4.10-15),
// el que usa Excel 2010 o posterior. Todo ocurre en el navegador con Web Crypto: la contraseña no se guarda
// ni se envía a ningún sitio, y solo vive en memoria mientras dura la importación.
import * as XLSX from '@e965/xlsx';

const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const BLK_VERIFIER_INPUT = [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79];
const BLK_VERIFIER_HASH = [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e];
const BLK_KEY = [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6];

export class PasswordError extends Error {}

const subtle = () => globalThis.crypto.subtle;
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const cat = (...a: Uint8Array[]) => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of a) { out.set(x, o); o += x.length; }
  return out;
};
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const HASHES: Record<string, string> = { SHA512: 'SHA-512', SHA384: 'SHA-384', SHA256: 'SHA-256', SHA1: 'SHA-1' };
const hashFn = (alg: string) => {
  const name = HASHES[alg.replace('-', '').toUpperCase()];
  if (!name) throw new Error(`Algoritmo de hash no compatible: ${alg}`);
  return async (d: Uint8Array) => new Uint8Array(await subtle().digest(name, d as BufferSource));
};
/** Ajusta a la longitud pedida: trunca o rellena con 0x36 (según la especificación). */
const fit = (b: Uint8Array, n: number) => (b.length >= n ? b.slice(0, n) : cat(b, new Uint8Array(n - b.length).fill(0x36)));

/** AES-CBC sin relleno (Web Crypto exige PKCS#7: se añade un bloque de relleno válido y se descarta). */
async function aesCbcRaw(keyBytes: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  if (data.length === 0 || data.length % 16) throw new Error('Bloque cifrado de longitud inválida.');
  const key = await subtle().importKey('raw', keyBytes as BufferSource, 'AES-CBC', false, ['encrypt', 'decrypt']);
  const last = data.slice(data.length - 16);
  const pad = new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv: last as BufferSource }, key, new Uint8Array(16).fill(16) as BufferSource)).slice(0, 16);
  return new Uint8Array(await subtle().decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, key, cat(data, pad) as BufferSource));
}

const attrs = (xml: string, tag: string) => {
  const m = xml.match(new RegExp(`<${tag}\\b([^>]*)>`));
  if (!m) throw new Error(`Cabecera de cifrado incompleta (${tag}).`);
  const out: Record<string, string> = {};
  for (const a of m[1].matchAll(/(\w+)="([^"]*)"/g)) out[a[1]] = a[2];
  return out;
};

/** ¿Es un libro cifrado (contenedor OLE con EncryptionInfo)? */
export function isEncrypted(data: ArrayBuffer): boolean {
  const h = new Uint8Array(data, 0, 4);
  if (!OLE.every((b, i) => h[i] === b)) return false;
  try { return !!XLSX.CFB.find(XLSX.CFB.read(new Uint8Array(data), { type: 'array' }), 'EncryptionInfo'); } catch { return false; }
}

/** Devuelve el .xlsx descifrado. Lanza PasswordError si la contraseña no es correcta. */
export async function decryptXlsx(data: ArrayBuffer, password: string): Promise<ArrayBuffer> {
  const cfb = XLSX.CFB.read(new Uint8Array(data), { type: 'array' });
  const infoE = XLSX.CFB.find(cfb, 'EncryptionInfo');
  const pkgE = XLSX.CFB.find(cfb, 'EncryptedPackage');
  if (!infoE?.content || !pkgE?.content) throw new Error('El fichero no es un Excel cifrado reconocible.');
  const info = new Uint8Array(infoE.content as ArrayLike<number> as Uint8Array);
  const vMajor = info[0] | (info[1] << 8), vMinor = info[2] | (info[3] << 8);
  if (vMajor !== 4 || vMinor !== 4) throw new Error('Cifrado antiguo no compatible: guarda el libro sin contraseña y vuelve a importarlo.');
  const xml = new TextDecoder().decode(info.slice(8));
  const kd = attrs(xml, 'keyData');
  const ek = attrs(xml, 'p:encryptedKey');
  if (kd.cipherAlgorithm !== 'AES' || ek.cipherAlgorithm !== 'AES') throw new Error('Algoritmo de cifrado no compatible.');

  const H = hashFn(ek.hashAlgorithm);
  const keyLen = +ek.keyBits / 8;
  let h = await H(cat(b64(ek.saltValue), new Uint8Array(Uint16Array.from(password, (c) => c.charCodeAt(0)).buffer)));
  for (let i = 0; i < +ek.spinCount; i++) h = await H(cat(u32(i), h));
  const derive = async (blk: number[]) => fit(await H(cat(h, Uint8Array.from(blk))), keyLen);
  const ekSalt = b64(ek.saltValue);

  const vIn = await aesCbcRaw(await derive(BLK_VERIFIER_INPUT), ekSalt, b64(ek.encryptedVerifierHashInput));
  const vHash = await aesCbcRaw(await derive(BLK_VERIFIER_HASH), ekSalt, b64(ek.encryptedVerifierHashValue));
  const calc = await H(vIn.slice(0, +ek.saltSize));
  if (!calc.every((b, i) => b === vHash[i])) throw new PasswordError('Contraseña incorrecta.');

  const secret = (await aesCbcRaw(await derive(BLK_KEY), ekSalt, b64(ek.encryptedKeyValue))).slice(0, +kd.keyBits / 8);
  const HK = hashFn(kd.hashAlgorithm);
  const kdSalt = b64(kd.saltValue);
  const pkg = new Uint8Array(pkgE.content as ArrayLike<number> as Uint8Array);
  const size = Number(new DataView(pkg.buffer, pkg.byteOffset, 8).getBigUint64(0, true));
  const parts: Uint8Array[] = [];
  for (let off = 8, i = 0; off < pkg.length; off += 4096, i++) {
    const iv = fit(await HK(cat(kdSalt, u32(i))), +kd.blockSize);
    parts.push(await aesCbcRaw(secret, iv, pkg.slice(off, Math.min(off + 4096, pkg.length))));
  }
  const out = cat(...parts).slice(0, size);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

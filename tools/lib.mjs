// encrypt.mjs と decrypt.mjs の共通部分
import {webcrypto as c} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const at = (...p) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', ...p);
export const die = m => { console.error('エラー: ' + m); process.exit(1); };
export const readJSON = p => JSON.parse(fs.readFileSync(p, 'utf8'));
export const subject = id => {
  const list = readJSON(at('subjects.json'));
  if (!/^[a-z0-9-]+$/.test(id || '') || !list.some(s => s.id === id)) die(`科目idを指定してください（subjects.json にあるもの: ${list.map(s => s.id).join(', ')}）`);
  return {enc: at('enc', id), data: at('data', id)};
};
export const normal = s => s.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
export const makeKey = async (pass, salt, iterations) => {
  const base = await c.subtle.importKey('raw', new TextEncoder().encode(normal(pass)), 'PBKDF2', false, ['deriveKey']);
  return c.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
};
export const seal = async (key, buf) => {
  const iv = c.getRandomValues(new Uint8Array(12));
  return Buffer.concat([iv, Buffer.from(await c.subtle.encrypt({name: 'AES-GCM', iv}, key, buf))]);
};
export const unseal = async (key, file) => {
  const b = fs.readFileSync(file);
  return Buffer.from(await c.subtle.decrypt({name: 'AES-GCM', iv: b.subarray(0, 12)}, key, b.subarray(12)));
};
export const random = n => c.getRandomValues(new Uint8Array(n));

// 合言葉は全科目で共通。data/passphrase.txt に置く（コミットしない）
export const ITER = 600000;
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789x'; // 読み間違えやすい文字は使わない
export const newPass = () => [...random(20)].map(b => ABC[b % 32]).join('').match(/.{4}/g).join('-');
export const readPass = () => {
  const f = at('data/passphrase.txt');
  if (!fs.existsSync(f)) die('合言葉を data/passphrase.txt に書いてください。');
  return fs.readFileSync(f, 'utf8');
};

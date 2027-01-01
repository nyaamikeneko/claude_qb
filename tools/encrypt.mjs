// data/ の問題と図を暗号化して enc/ に書き出す（GitHub Pages 用）。
// 合言葉は data/passphrase.txt（コミットしない）。なければ自動で作る。
import {webcrypto as c} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), at = p => path.join(root, p);
const ITER = 600000, ABC = 'abcdefghjkmnpqrstuvwxyz23456789x'; // 読み間違えやすい文字は使わない
const pf = at('data/passphrase.txt');
if (!fs.existsSync(pf)) {
  const s = [...c.getRandomValues(new Uint8Array(20))].map(b => ABC[b % 32]).join('');
  fs.writeFileSync(pf, s.match(/.{4}/g).join('-') + '\n');
}
const pass = fs.readFileSync(pf, 'utf8').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
if (pass.length < 16) throw Error('合言葉は英数字16文字以上にしてください');

// salt を引き継ぐと、合言葉を入力済みの端末で再入力がいらない。合言葉を変えるときは --all を付ける
const all = process.argv.includes('--all'), mf = at('enc/meta.json');
const salt = !all && fs.existsSync(mf) ? Buffer.from(JSON.parse(fs.readFileSync(mf, 'utf8')).salt, 'base64') : c.getRandomValues(new Uint8Array(16));
const fresh = all || !fs.existsSync(mf);
const base = await c.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
const key = await c.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt']);
const seal = async buf => {
  const iv = c.getRandomValues(new Uint8Array(12));
  return Buffer.concat([iv, Buffer.from(await c.subtle.encrypt({name: 'AES-GCM', iv}, key, buf))]);
};

fs.mkdirSync(at('enc'), {recursive: true});
const qs = JSON.parse(fs.readFileSync(at('data/questions.json'), 'utf8')), files = {};
let n = 0;
for (const q of qs) for (const [f] of q.img) {
  files[f] = `f${n++}.bin`;
  if (fresh) fs.writeFileSync(at('enc/' + files[f]), await seal(fs.readFileSync(at('data/img/' + f))));
}
fs.writeFileSync(at('enc/q.bin'), await seal(Buffer.from(JSON.stringify({qs, files}))));
fs.writeFileSync(at('enc/meta.json'), JSON.stringify({salt: Buffer.from(salt).toString('base64'), iter: ITER}) + '\n');
console.log('図', n, '枚と問題', qs.length, '問を暗号化しました');

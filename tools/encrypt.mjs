// data/<科目>/ の問題と図を暗号化して enc/<科目>/ に書き出す。
// 使い方: node tools/encrypt.mjs <科目id>
// 合言葉は全科目共通で data/passphrase.txt（コミットしない）。変えるときは tools/rekey.mjs。
import fs from 'node:fs';
import path from 'node:path';
import {at, subject, die, readJSON, makeKey, seal, unseal, random, readPass, newPass, ITER} from './lib.mjs';

const dir = subject(process.argv[2]);
const D = (...p) => path.join(dir.data, ...p), E = (...p) => path.join(dir.enc, ...p);
if (!fs.existsSync(D('questions.json'))) die('questions.json がありません。先に build_data.py か decrypt.mjs を実行してください。');

// データの検査
const qs = readJSON(D('questions.json')), bad = [], seen = new Set();
for (const q of qs) {
  const e = [];
  if (!/^[\w-]+$/.test(q.id) || seen.has(q.id)) e.push('idが空・重複・不正');
  seen.add(q.id);
  if (!Number.isInteger(q.year)) e.push('yearが整数でない');
  if (!q.stem || !q.cat || !q.dx || !q.point) e.push('stem/cat/dx/pointのどれかが空');
  if (!Array.isArray(q.opts) || q.opts.length < 2 || q.opts.length > 5 || q.opts.some(o => !o)) e.push('optsは空でない2〜5個');
  else {
    if (!q.ans?.length || q.ans.some(a => !'abcde'.slice(0, q.opts.length).includes(a)) || [...q.ans].sort().join() !== q.ans.join()) e.push('ansが空・範囲外・順不同');
    if (q.ex?.length !== q.opts.length || q.ex.some(x => !x)) e.push('exは選択肢と同じ数だけ必要');
  }
  if (!['解答', '仮解答', '推定'].includes(q.src)) e.push('srcは 解答/仮解答/推定');
  if (!Array.isArray(q.img)) e.push('imgが配列でない');
  else for (const [f] of q.img) if (!/^[\w-]+\.jpg$/.test(f) || !fs.existsSync(D('img', f))) e.push('図がない: ' + f);
  if (e.length) bad.push(`${q.id}: ${e.join(' / ')}`);
}
if (!qs.length || bad.length) die(`問題データに不備があります（${bad.length}問）\n` + bad.slice(0, 10).join('\n') + (bad.length > 10 ? '\n…' : ''));

const mf = at('enc/meta.json');
if (!fs.existsSync(mf)) { // 最初の1回だけ合言葉と salt を作る
  if (!fs.existsSync(at('data/passphrase.txt'))) fs.writeFileSync(at('data/passphrase.txt'), newPass() + '\n');
  fs.mkdirSync(at('enc'), {recursive: true});
  fs.writeFileSync(mf, JSON.stringify({salt: Buffer.from(random(16)).toString('base64'), iter: ITER}) + '\n');
}
const meta = readJSON(mf), key = await makeKey(readPass(), Buffer.from(meta.salt, 'base64'), meta.iter);
// ほかの科目と違う合言葉で暗号化してしまうのを防ぐ
for (const d of fs.readdirSync(at('enc'))) if (fs.existsSync(at('enc', d, 'q.bin'))) await unseal(key, at('enc', d, 'q.bin')).catch(() => die('data/passphrase.txt の合言葉が、今の enc/ と違います。'));
fs.mkdirSync(dir.enc, {recursive: true});
let wrote = 0;
const put = async (name, buf) => { // 中身が同じファイルは書き直さない
  if (fs.existsSync(E(name)) && (await unseal(key, E(name)).catch(() => null))?.equals(buf)) return;
  fs.writeFileSync(E(name), await seal(key, buf)); wrote++;
};
const files = {};
for (const q of qs) for (const [f] of q.img) { files[f] = `f${Object.keys(files).length}.bin`; await put(files[f], fs.readFileSync(D('img', f))); }
await put('q.bin', Buffer.from(JSON.stringify({qs, files})));
const used = new Set(Object.values(files));
for (const f of fs.readdirSync(dir.enc)) if (/^f\d+\.bin$/.test(f) && !used.has(f)) fs.unlinkSync(E(f)); // 使わなくなった図
console.log(`${qs.length}問・図${used.size}枚（書き換え ${wrote}ファイル）`);

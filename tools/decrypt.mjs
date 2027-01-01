// enc/<科目>/ を復号して data/<科目>/ に questions.json と img/ を書き出す。
// 使い方: 合言葉を data/passphrase.txt に書いてから node tools/decrypt.mjs <科目id> [--force]
import fs from 'node:fs';
import path from 'node:path';
import {at, subject, die, readJSON, makeKey, unseal, readPass} from './lib.mjs';

const dir = subject(process.argv[2]), D = (...p) => path.join(dir.data, ...p), E = (...p) => path.join(dir.enc, ...p);
if (!fs.existsSync(E('q.bin'))) die('この科目の暗号化データはまだありません。');
if (fs.existsSync(D('questions.json')) && !process.argv.includes('--force')) die('questions.json がすでにあります。上書きしてよければ --force を付けてください。');
const meta = readJSON(at('enc/meta.json')), key = await makeKey(readPass(), Buffer.from(meta.salt, 'base64'), meta.iter);
const {qs, files} = JSON.parse(await unseal(key, E('q.bin')).catch(() => die('合言葉が違います。')));
fs.mkdirSync(D('img'), {recursive: true});
for (const [name, f] of Object.entries(files)) fs.writeFileSync(D('img', path.basename(name)), await unseal(key, E(f)));
fs.writeFileSync(D('questions.json'), '[\n' + qs.map(q => JSON.stringify(q)).join(',\n') + '\n]\n');
console.log(`${qs.length}問・図${Object.keys(files).length}枚を ${dir.data} に書き出しました`);

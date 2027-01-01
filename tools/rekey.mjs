// 合言葉を変える。全科目の enc/ を新しい合言葉で暗号化し直し、data/passphrase.txt を書き換える。
// 使い方: 今の合言葉が data/passphrase.txt にある状態で node tools/rekey.mjs
import fs from 'node:fs';
import {at, readPass, readJSON, makeKey, seal, unseal, random, newPass, ITER, die} from './lib.mjs';

const meta = readJSON(at('enc/meta.json')), old = await makeKey(readPass(), Buffer.from(meta.salt, 'base64'), meta.iter);
const pass = newPass(), salt = Buffer.from(random(16)), key = await makeKey(pass, salt, ITER), out = [];
for (const d of fs.readdirSync(at('enc'), {withFileTypes: true})) if (d.isDirectory())
  for (const f of fs.readdirSync(at('enc', d.name))) if (f.endsWith('.bin')) {
    const p = at('enc', d.name, f);
    out.push([p, await seal(key, await unseal(old, p).catch(() => die('今の合言葉では復号できません: ' + p)))]);
  }
fs.writeFileSync(at('data/passphrase.txt'), pass + '\n');
for (const [p, b] of out) fs.writeFileSync(p, b);
fs.writeFileSync(at('enc/meta.json'), JSON.stringify({salt: salt.toString('base64'), iter: ITER}) + '\n');
console.log(`${out.length}ファイルを新しい合言葉にしました。合言葉: data/passphrase.txt`);

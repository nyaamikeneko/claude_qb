// 解答状況の集計サーバー（Cloudflare Workers + D1）
//   POST /answers  アプリから。合言葉から作ったトークンを持つ端末だけ受け付ける
//   POST /visit    アプリから。訪問1回につき1行。IPと地域はここで付ける。90日で消す
//   POST /forget   アプリから。その端末の訪問記録を消す
//   GET  /devices  集計画面から。端末の一覧
//   GET  /device?uid=<番号>  集計画面から。1台の訪問と、説明を表示した後の解答
//   GET  /summary?sub=<科目id>  集計画面から。管理パスワードが必要
//   POST /accept   集計画面から。受け付けるトークンを登録する
const KEEP = 90, DAY = 864e5, JST = 324e5;
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const SUBJECT = /^[a-z0-9-]{1,40}$/;
const valid = (e, now) => e && typeof e === 'object' && SUBJECT.test(e.sub) && /^[\w-]{1,40}$/.test(e.id)
  && Number.isInteger(e.t) && e.t > 16e11 && e.t < now + DAY && /^[a-e]{1,5}$/.test(e.a) && (e.ok === 0 || e.ok === 1) && ['◎', '○', '△', '×', '−'].includes(e.s);

const body = async (req, max) => { // 大きすぎる送信は読み切らずに捨てる
  let n = 0, s = ''; const d = new TextDecoder();
  if (req.body) for await (const c of req.body) { if ((n += c.length) > max) return null; s += d.decode(c, {stream: true}); }
  try { const o = JSON.parse(s + d.decode()); return o && typeof o === 'object' ? o : null; } catch { return null; }
};

const accepted = async (env, t) => typeof t === 'string' && (await env.DB.prepare("SELECT v FROM conf WHERE k = 'accept'").first())?.v === await hex(t);
const UID = /^[0-9a-f]{32}$/, isObj = o => o && typeof o === 'object' && !Array.isArray(o);
// 想定した形と長さの値だけを残す
const flat = o => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([k, v]) => /^[a-z]{1,10}$/.test(k) && (typeof v === 'string' || Number.isFinite(v))).slice(0, 40).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 600) : v]));
const nums = (o, n) => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([k, a]) => /^[\w-]{1,40}$/.test(k) && Array.isArray(a) && a.length === n && a.every(x => Number.isInteger(x) && x >= 0 && x < 1e6)).slice(0, 300));

const route = async (req, env) => {
  const url = new URL(req.url), at = `${req.method} ${url.pathname}`, now = Date.now();
  if (at === 'POST /answers') {
    const b = await body(req, 65536);
    if (!b || typeof b.token !== 'string' || !UID.test(b.uid) || !Array.isArray(b.ev) || b.ev.length > 200) return [400, {error: 'bad request'}];
    if (!await accepted(env, b.token)) return [403, {error: 'token'}];
    const ev = b.ev.filter(e => valid(e, now));
    // 同じ解答が再送されても1件のまま。自己評価の変更だけ反映する
    if (ev.length) await env.DB.prepare(`INSERT INTO ev (sub, qid, uid, t, a, ok, s)
      SELECT j.value->>'sub', j.value->>'id', ?1, j.value->>'t', j.value->>'a', j.value->>'ok', j.value->>'s' FROM json_each(?2) j WHERE true
      ON CONFLICT DO UPDATE SET s = excluded.s`).bind(b.uid, JSON.stringify(ev)).run();
    return [200, {ok: ev.length}];
  }
  if (at === 'POST /visit' || at === 'POST /forget') {
    const b = await body(req, 65536);
    if (!b || !UID.test(b.uid)) return [400, {error: 'bad request'}];
    if (!await accepted(env, b.token)) return [403, {error: 'token'}];
    if (at === 'POST /forget') { await env.DB.prepare('DELETE FROM visit WHERE uid = ?').bind(b.uid).run(); return [200, {ok: 1}]; }
    if (!/^[0-9a-f]{16}$/.test(b.vid) || !SUBJECT.test(b.sub) || !Number.isInteger(b.since) || b.since < 16e11) return [400, {error: 'bad request'}];
    const c = req.cf || {}, net = {country: c.country, region: c.region, city: c.city, asn: c.asn, org: c.asOrganization, tls: c.tlsVersion, http: c.httpProtocol};
    await env.DB.prepare(`INSERT INTO visit (uid, vid, sub, t, last, since, ip, net, fp, ref, v, q) VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
      ON CONFLICT DO UPDATE SET last = excluded.last, ip = excluded.ip, net = excluded.net, fp = excluded.fp, v = excluded.v, q = excluded.q`)
      .bind(b.uid, b.vid, b.sub, now, b.since, req.headers.get('CF-Connecting-IP') || '', JSON.stringify(net), JSON.stringify(flat(b.fp)), String(b.ref || '').slice(0, 200), JSON.stringify(nums(b.v, 2)), JSON.stringify(nums(b.q, 3))).run();
    return [200, {ok: 1}];
  }
  if (!['GET /summary', 'GET /devices', 'GET /device', 'POST /accept'].includes(at)) return [404, {error: 'not found'}];

  const pw = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!env.ADMIN_KEY || await hex(pw) !== await hex(env.ADMIN_KEY)) return [401, {error: 'password'}];
  if (at === 'POST /accept') {
    const b = await body(req, 1000);
    if (!/^[0-9a-f]{64}$/.test(b?.token)) return [400, {error: 'bad request'}];
    await env.DB.prepare("INSERT INTO conf VALUES ('accept', ?) ON CONFLICT DO UPDATE SET v = excluded.v").bind(await hex(b.token)).run();
    return [200, {ok: 1}];
  }
  const open = r => { for (const k of ['net', 'fp', 'v', 'q']) if (r[k]) r[k] = JSON.parse(r[k]); return r; };
  if (at === 'GET /devices') {
    // max(last) と同じ行の fp などが返る（SQLiteの仕様）。ips は同じ端末の推定に使う
    const {results} = await env.DB.prepare(`SELECT uid, count(*) n, min(t) first, max(last) last, json_group_array(DISTINCT ip) ips, ip, net, fp FROM visit GROUP BY uid ORDER BY last DESC LIMIT 500`).all();
    return [200, {keep: KEEP, devices: results.map(r => ({...open(r), ips: JSON.parse(r.ips)}))}];
  }
  if (at === 'GET /device') {
    const uid = url.searchParams.get('uid') || ''; if (!UID.test(uid)) return [400, {error: 'bad request'}];
    // 説明を表示する前の解答は「匿名」と案内して集めたものなので、端末と結びつけない
    const [v, a] = await env.DB.batch([
      env.DB.prepare('SELECT vid, sub, t, last, ip, net, ref, v, q FROM visit WHERE uid = ? ORDER BY t DESC LIMIT 100').bind(uid),
      env.DB.prepare('SELECT sub, qid, t, a, ok, s FROM ev WHERE uid = ?1 AND t >= (SELECT min(since) FROM visit WHERE uid = ?1) ORDER BY t DESC LIMIT 300').bind(uid)]);
    return [200, {visits: v.results.map(open), answers: a.results}];
  }
  const sub = url.searchParams.get('sub') || '';
  if (!SUBJECT.test(sub)) return [400, {error: 'bad request'}];
  const today = Math.floor((now + JST) / DAY) * DAY - JST, q = (sql, ...v) => env.DB.prepare(sql).bind(...v);
  const [conf, total, days, qs, users, times] = (await env.DB.batch([
    q("SELECT v FROM conf WHERE k = 'accept'"),
    q(`SELECT count(*) n, count(DISTINCT uid) users, count(DISTINCT CASE WHEN t >= ?2 THEN uid END) today, count(DISTINCT CASE WHEN t >= ?3 THEN uid END) week
      FROM ev WHERE sub = ?1`, sub, today, today - 6 * DAY),
    q(`SELECT date((t + ${JST}) / 1000, 'unixepoch') d, count(*) n, count(DISTINCT uid) users FROM ev WHERE sub = ?1 AND t >= ?2 GROUP BY d ORDER BY d`, sub, today - 13 * DAY),
    // 正答率は各利用者の1回目の解答で出す（解き直しで上がるのを除く）
    q(`WITH f AS (SELECT qid, a, ok, count(*) c, min(t) FROM ev WHERE sub = ?1 GROUP BY qid, uid)
      SELECT qid id, count(*) users, sum(c) n, sum(ok) ok, sum(instr(a,'a')>0) a, sum(instr(a,'b')>0) b, sum(instr(a,'c')>0) c, sum(instr(a,'d')>0) d, sum(instr(a,'e')>0) e FROM f GROUP BY qid`, sub),
    q(`SELECT count(*) n, count(DISTINCT qid) qs, sum(ok) ok, max(t) last FROM ev WHERE sub = ?1 GROUP BY ev.uid ORDER BY last DESC LIMIT 200`, sub),
    // 解答までの平均秒数と、開いたが解かずに終えた回数
    q(`SELECT j.key id, avg(CASE WHEN j.value->>2 = 1 AND j.value->>0 > 0 THEN j.value->>0 END) sec, sum(j.value->>2 = 0) quit FROM visit, json_each(visit.q) j WHERE visit.sub = ?1 GROUP BY j.key`, sub)
  ])).map(r => r.results);
  return [200, {accept: conf[0]?.v || null, today, total: total[0], days, qs, users, times}];
};

export default {
  async scheduled(_, env) { await env.DB.prepare('DELETE FROM visit WHERE last < ?').bind(Date.now() - KEEP * DAY).run(); },
  async fetch(req, env) {
    const h = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, Vary: 'Origin'};
    if (req.headers.get('Origin') !== env.ALLOWED_ORIGIN) return new Response('{"error":"origin"}', {status: 403, headers: h});
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: {...h, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400'}});
    let r; try { r = await route(req, env); } catch (e) { console.error(e.message); r = [500, {error: 'server'}]; }
    return new Response(JSON.stringify(r[1]), {status: r[0], headers: h});
  }
};

// 解答状況の集計サーバー（Cloudflare Workers + D1）
//   POST /answers  アプリから。合言葉から作ったトークンを持つ端末だけ受け付ける
//   GET  /summary?sub=<科目id>  集計画面から。管理パスワードが必要
//   POST /accept   集計画面から。受け付けるトークンを登録する
const DAY = 864e5, JST = 324e5;
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const SUBJECT = /^[a-z0-9-]{1,40}$/;
const valid = (e, now) => e && typeof e === 'object' && SUBJECT.test(e.sub) && /^[\w-]{1,40}$/.test(e.id)
  && Number.isInteger(e.t) && e.t > 16e11 && e.t < now + DAY && /^[a-e]{1,5}$/.test(e.a) && (e.ok === 0 || e.ok === 1) && ['◎', '○', '△', '×', '−'].includes(e.s);

const body = async (req, max) => { // 大きすぎる送信は読み切らずに捨てる
  let n = 0, s = ''; const d = new TextDecoder();
  if (req.body) for await (const c of req.body) { if ((n += c.length) > max) return null; s += d.decode(c, {stream: true}); }
  try { const o = JSON.parse(s + d.decode()); return o && typeof o === 'object' ? o : null; } catch { return null; }
};

const route = async (req, env) => {
  const url = new URL(req.url), at = `${req.method} ${url.pathname}`, now = Date.now();
  if (at === 'POST /answers') {
    const b = await body(req, 65536);
    if (!b || typeof b.token !== 'string' || !/^[0-9a-f]{32}$/.test(b.uid) || !Array.isArray(b.ev) || b.ev.length > 200) return [400, {error: 'bad request'}];
    const c = await env.DB.prepare("SELECT v FROM conf WHERE k = 'accept'").first();
    if (!c || c.v !== await hex(b.token)) return [403, {error: 'token'}];
    const ev = b.ev.filter(e => valid(e, now));
    // 同じ解答が再送されても1件のまま。自己評価の変更だけ反映する
    if (ev.length) await env.DB.prepare(`INSERT INTO ev (sub, qid, uid, t, a, ok, s)
      SELECT j.value->>'sub', j.value->>'id', ?1, j.value->>'t', j.value->>'a', j.value->>'ok', j.value->>'s' FROM json_each(?2) j WHERE true
      ON CONFLICT DO UPDATE SET s = excluded.s`).bind(b.uid, JSON.stringify(ev)).run();
    return [200, {ok: ev.length}];
  }
  if (at !== 'GET /summary' && at !== 'POST /accept') return [404, {error: 'not found'}];

  const pw = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!env.ADMIN_KEY || await hex(pw) !== await hex(env.ADMIN_KEY)) return [401, {error: 'password'}];
  if (at === 'POST /accept') {
    const b = await body(req, 1000);
    if (!/^[0-9a-f]{64}$/.test(b?.token)) return [400, {error: 'bad request'}];
    await env.DB.prepare("INSERT INTO conf VALUES ('accept', ?) ON CONFLICT DO UPDATE SET v = excluded.v").bind(await hex(b.token)).run();
    return [200, {ok: 1}];
  }
  const sub = url.searchParams.get('sub') || '';
  if (!SUBJECT.test(sub)) return [400, {error: 'bad request'}];
  const today = Math.floor((now + JST) / DAY) * DAY - JST, q = (sql, ...v) => env.DB.prepare(sql).bind(...v);
  const [conf, total, days, qs, users] = (await env.DB.batch([
    q("SELECT v FROM conf WHERE k = 'accept'"),
    q(`SELECT count(*) n, count(DISTINCT uid) users, count(DISTINCT CASE WHEN t >= ?2 THEN uid END) today, count(DISTINCT CASE WHEN t >= ?3 THEN uid END) week
      FROM ev WHERE sub = ?1`, sub, today, today - 6 * DAY),
    q(`SELECT date((t + ${JST}) / 1000, 'unixepoch') d, count(*) n, count(DISTINCT uid) users FROM ev WHERE sub = ?1 AND t >= ?2 GROUP BY d ORDER BY d`, sub, today - 13 * DAY),
    // 正答率は各利用者の1回目の解答で出す（解き直しで上がるのを除く）
    q(`WITH f AS (SELECT qid, a, ok, count(*) c, min(t) FROM ev WHERE sub = ?1 GROUP BY qid, uid)
      SELECT qid id, count(*) users, sum(c) n, sum(ok) ok, sum(instr(a,'a')>0) a, sum(instr(a,'b')>0) b, sum(instr(a,'c')>0) c, sum(instr(a,'d')>0) d, sum(instr(a,'e')>0) e FROM f GROUP BY qid`, sub),
    q(`SELECT substr(uid, 1, 6) uid, count(*) n, count(DISTINCT qid) qs, sum(ok) ok, max(t) last FROM ev WHERE sub = ?1 GROUP BY ev.uid ORDER BY last DESC LIMIT 200`, sub)
  ])).map(r => r.results);
  return [200, {accept: conf[0]?.v || null, today, total: total[0], days, qs, users}];
};

export default {
  async fetch(req, env) {
    const h = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, Vary: 'Origin'};
    if (req.headers.get('Origin') !== env.ALLOWED_ORIGIN) return new Response('{"error":"origin"}', {status: 403, headers: h});
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: {...h, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400'}});
    let r; try { r = await route(req, env); } catch (e) { console.error(e.message); r = [500, {error: 'server'}]; }
    return new Response(JSON.stringify(r[1]), {status: r[0], headers: h});
  }
};

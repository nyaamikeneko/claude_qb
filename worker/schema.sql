-- 解答1回につき1行。氏名・IPアドレス・メモ・問題文は入れない
CREATE TABLE IF NOT EXISTS ev (
  sub TEXT NOT NULL, qid TEXT NOT NULL, uid TEXT NOT NULL, t INTEGER NOT NULL,
  a TEXT NOT NULL, ok INTEGER NOT NULL, s TEXT NOT NULL,
  PRIMARY KEY (sub, qid, uid, t)
) WITHOUT ROWID;
-- accept: 受け付ける送信トークンの SHA-256
CREATE TABLE IF NOT EXISTS conf (k TEXT PRIMARY KEY, v TEXT NOT NULL);
-- 訪問1回につき1行。IPアドレスと端末の特徴を含む。最後の通信から90日で消す（src/index.js の scheduled）
-- since: 利用者に記録の説明を表示した時刻。これより前の解答は端末と結びつけない
CREATE TABLE IF NOT EXISTS visit (
  uid TEXT NOT NULL, vid TEXT NOT NULL, sub TEXT NOT NULL, t INTEGER NOT NULL, last INTEGER NOT NULL, since INTEGER NOT NULL,
  ip TEXT NOT NULL, net TEXT NOT NULL, fp TEXT NOT NULL, ref TEXT NOT NULL, v TEXT NOT NULL, q TEXT NOT NULL,
  PRIMARY KEY (uid, vid)
);
CREATE INDEX IF NOT EXISTS visit_last ON visit (last);

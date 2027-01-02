# AGENTS.md

医学部の過去問を1問ずつ解く学習アプリ。ビルド不要の静的ページで、GitHub Pages から配信する。利用者は主に iPhone。

## 絶対に守ること

このリポジトリは**公開**。試験問題と症例画像を平文で載せない。

- `data/`（平文の問題・図・解説・合言葉）と問題PDFはコミットしない。`.gitignore` を外したり `git add -f` したりしない。
- 合言葉を、コード・コミットメッセージ・プルリクエスト・Issue に書かない。
- 公開するのは `tools/encrypt.mjs` が作る `enc/` だけ。
- コミット前に `git status` と `git diff --cached --stat` を見て、問題文・解答・図が平文で入っていないことを確かめる。
- 図に氏名・ID・施設名などが写っていないか、`data/<科目>/img/` を全部見る。写っていたら `crop_top` で切るか、画像を塗りつぶす。
- `index.html` は合言葉を扱う。外部スクリプト・解析タグ・外部への送信を足さない。例外は `worker/` への利用状況の記録だけ。送る項目（`index.html` の `NOTE` に書いた解答・使い方・通信・端末の特徴）を増やすときは、先に利用者へ確認し、`NOTE` も直す。説明を表示する前と、送信オフの端末からは訪問記録を送らない。解答と端末の番号はオフにできない（統計用）。ただし `qb-stat` の `off` が1の端末は、全部止まると案内していた頃に止めたので、解答も送らない。集めたデータをリポジトリに置かない。合言葉・復号鍵・メモ・問題文は送らない。
- 集計の管理パスワード（`ADMIN_KEY`）とCloudflareのAPIトークンを、コード・コミット・Issue に書かない。

## 構成

| 場所 | 内容 |
|---|---|
| `index.html` | アプリ全体（HTML・CSS・JS） |
| `stats.html` | 解答状況の集計画面（管理パスワードが必要） |
| `config.json` | 集計サーバーのURL。空なら送信しない |
| `worker/` | 集計サーバー（Cloudflare Workers + D1） |
| `subjects.json` | 科目の一覧（公開される） |
| `enc/<科目id>/` | 暗号化した問題と図。手で編集しない |
| `data/<科目id>/` | 平文データ。コミットしない |
| `data/passphrase.txt` | 合言葉。全科目で共通の1つ。コミットしない |
| `tools/build_data.py` | 問題PDF → `data/` |
| `tools/encrypt.mjs` / `decrypt.mjs` | `data/` ⇄ `enc/` |
| `tools/rekey.mjs` | 合言葉を変えて全科目を暗号化し直す |

必要なもの: Node.js 20以上。PDFを読むときは Python 3 と `pip install pymupdf pillow`。

## UIを変える

`index.html` を直し、`python3 -m http.server 8000` で http://localhost:8000/ を開く。

- 問題を表示するには合言葉が要る。持っていなければ利用者に聞く。
- `?s=<科目id>` で科目を指定できる。`?plain` を付けると `enc/` でなく `data/` を表示する。
- 幅390pxと320pxで横にはみ出さないこと、解答・再読み込み後の記録保持を確かめる。
- 記録は `localStorage` の `qb-<科目id>-v1`。利用者の記録が消えるので、このキー・科目id・問題idは変えない。保存形式を変えるときは古い形式も読めるようにする。

## 今ある問題・解説・図を直す

1. 合言葉を `data/passphrase.txt` に書く。
2. `node tools/decrypt.mjs <科目id>`
3. `data/<科目id>/questions.json` や `img/` を直す。
4. `node tools/encrypt.mjs <科目id>` を実行し、`enc/` をコミットする。

同じ科目の `enc/` を2人が別々に変えると、暗号化されているためマージできない。先に最新を取り込み、1人ずつ直す。

## 科目を追加する（例: 呼吸器）

1. `subjects.json` に1件足す。
   - `id`: 半角の小文字・数字・ハイフン（例 `resp`）。後から変えない。
   - `name`: 画面に出す科目名。
   - `order`（任意）: 分野の並び順。
   - `ref`（任意）: 基準値の画面に足す表。`[["見出し", [["項目", "値"]]]]`
   - `exNote`（任意）: 解説の下の注意書き。省くと「AIが作成」と出る。人が書いた解説や資料の解説を使うときだけ変える。
2. `python3 tools/build_data.py resp 問題.pdf` を実行する。1回目は解説がなくても `questions.json` ができ、足りないものが「要対応」に出る。
3. 下の2つを `data/resp/` に作り、手順2をもう一度実行する。
4. 問題数、選択肢、解答、図をPDFと見比べる。**図は別の問題のものが混ざったり、欠けたりしやすいので全部見る。**
5. `node tools/encrypt.mjs resp` を実行する。先に今の合言葉を `data/passphrase.txt` に書いておく（科目ごとに分けない）。不備があれば止まって問題idを表示する。
6. `enc/resp/` と `subjects.json` をコミットする。科目が2つ以上になると、ホームに切り替えボタンが出る。

PDFの形が違って読み取れないときは `build_data.py` を直すか、`questions.json` と `img/` を直接作る。直した場合も、ほかの科目の出力が変わらないようにする。

### explanations.txt

1問1行、`|` 区切りの9列。番号はPDFに出てくる順（1から）。本文に `|` は使えない。

```
番号|分野|診断・テーマ|解法の要点|aの解説|bの解説|cの解説|dの解説|eの解説
```

同じ「診断・テーマ」の問題は互いにリンクされるので、表記をそろえる。

### overrides.json

すべて任意。

```json
{
  "category": {"元の分野名": "まとめ先の分野名"},
  "estimated": {"2023A4": "d"},
  "caution": {"2022C62": "資料の解答に疑問がある理由"},
  "rotate": {"2022C63": 90},
  "crop_top": {"2024B64": 0.125},
  "provisional_until": 2023
}
```

- `estimated`: 資料に解答がない問題だけに使う。画面に「AIによる推定」と出る。
- `caution`: 資料の解答が誤りと思われるとき、解答は変えずに理由を書く。
- `provisional_until`: この年度までの解答を「仮解答」と表示する。

### questions.json の1件

```json
{"id": "2025A16", "n": 1, "year": 2025, "sec": "A", "num": 16, "cat": "分野", "dx": "テーマ",
 "stem": "問題文", "opts": ["a", "b", "c", "d", "e"], "ans": ["b"], "point": "解法の要点",
 "ex": ["aの解説", "b", "c", "d", "e"], "img": [["2025A16-1.jpg", 800, 600]], "src": "解答"}
```

`opts` は2〜5個、`ans` はアルファベット順で複数可、`img` は `[ファイル名, 幅, 高さ]`（jpgのみ）、`src` は `解答`・`仮解答`・`推定`。`note`（注意書き）は任意。

## 利用状況の記録

アプリは解答を `localStorage` の `qb-stat` にためて `worker/` に送る。届かなかった分は次に開いたときに送り直す。`?plain` では送らない。

- 訪問記録（`/visit`）は、起動時と画面を離れたときに送る。IPと地域はサーバーで付け、90日で自動削除する（`KEEP` と cron）。
- 端末と結びつけるのは、説明を表示した時刻（`since`）より後の解答だけ。前の解答は「匿名」と案内して集めたため、集計だけに使う。
- 送信のオフは「データ管理」で1回押せば済む形を保つ。分かりにくくしない。
- `schema.sql` を変えたら、先に `npx wrangler d1 execute qb-stats --remote --file schema.sql`、次に `npx wrangler deploy`、最後に画面を公開する。
- サーバーは、合言葉の復号鍵から作ったトークンを持つ端末だけを受け付ける。**`tools/rekey.mjs` で合言葉を変えたら**、アプリで新しい合言葉を入れてから `stats.html` を開き、「今の合言葉で受け付ける」を押す。
- 公開: `worker/` で `npx wrangler d1 create qb-stats` を実行して出たidを `wrangler.jsonc` に書き、`npx wrangler d1 execute qb-stats --remote --file schema.sql`、`npx wrangler deploy`、`npx wrangler secret put ADMIN_KEY` の順に実行する。最後にURL（末尾の `/` なし）を `config.json` の `stats` に書く。`wrangler.jsonc` は変更後に `npx wrangler deploy` で反映する。
- フォークでは `config.json` の `stats` を空にするか、自分のサーバーを作って `ALLOWED_ORIGIN` を自分のサイトに変える。

## 公開する

GitHub の Settings → Pages で「Deploy from a branch」を選び、公開するブランチと `/ (root)` を指定する。そのブランチに push すると数分で反映される。フォークでは自分のリポジトリで設定する。URLは `https://<ユーザー名>.github.io/<リポジトリ名>/`。

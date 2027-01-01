# 循環器QB

循環器内科・心臓血管外科の過去問を、QBオンライン風の画面で1問ずつ解く学習アプリです。
ビルド不要の静的ページで、解答履歴・自己評価・メモ・フォルダは `localStorage` に保存します。

## 問題データについて

試験問題・図・解答・解説は著作権と公開範囲の都合で、そのままの形ではこのリポジトリに含めていません（`data/` は `.gitignore` 済み）。

- `data/explanations.txt` … `番号|分野|テーマ|解法の要点|aの解説|b|c|d|e` を1問1行
- `data/overrides.json` … `{"estimated": {問題id: 解答}, "caution": {問題id: 注記}}`
- `data/questions.json` と `data/img/` … 下のコマンドで問題PDFから生成

```sh
pip install pymupdf pillow
python3 tools/build_data.py 問題.pdf
python3 -m http.server 8000   # http://localhost:8000 を開く
```

## GitHub Pages 版

`enc/` には、合言葉で暗号化した問題と図（PBKDF2-SHA256 60万回 + AES-256-GCM）だけを置きます。
`enc/` があると、アプリは最初に合言葉を尋ねます。合言葉はコミットしないでください。

```sh
node tools/encrypt.mjs   # data/passphrase.txt の合言葉で enc/q.bin を更新（図や合言葉を変えたら --all）
```

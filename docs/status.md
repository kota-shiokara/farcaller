# 現状（2026-12-18）

いまのコードは試作（2026-12-15 作成の `farcaller-spike`）を取り込んだもので、検証用の診断ページなどを含みます。

- コードは試作（`farcaller-spike`、manifest 0.0.3）を取り込み、検査に通るよう型注釈と lint の修正を入れ、そのあと純粋なロジックを `core/` に分けたもの。
- **検査は 4 段とも通る**（manifest → Biome → tsc → テスト 63 件。うち 15 件は分割前からのテストで、内容は変えていない）。検査を黙らせる書き方（`@ts-ignore`、`biome-ignore`、設定を緩める変更）は使っていない。`any` が残るのは雛形から来た `scripts/check-manifest.mjs` の 3 か所だけ。
- 型は JSDoc で付けた。モジュールをまたぐデータの形は `core/types.js`、UI と Service Worker の間のメッセージ（`Message`）の形は `background.js` に定義し、他のファイルは `import("./core/types.js").Item` のように参照する。
- `core/` への分割は、動きを変えない構成変更として行った。関数の中身はそのまま移し、`launcher.js`・`background.js`・`diag.js` は Chrome から読んだ値を `core/` の関数に渡して結果を使う形にした。`manifest.json`・HTML・`overlay-host.js` は変えていない。
- 型と lint を通すための書き換えも、動きが変わらない形にとどめた。動きが変わりうる 2 点（`autofocus` 属性と `role="listbox"` を外したこと）は「[決めたこと](./decisions.md)」と「[Chrome での確認待ち](./chrome-checks.md)」に書いた。
- これらの変更は Chrome の実機ではまだ確かめていない。`chrome.*` を差し替えたモックのページでは、ランチャーの表示・絞り込み・キーワード検索・行のクリックと、診断ページの各ボタン、`background.js` の読み込みとメッセージの処理が、実行時エラーなく動いた。

# 決めたこと

実装中に決めた、コードからは読み取れない判断を日付付きで追記する。

- 2026-12-16: minstrel とは別の拡張のままにする。既存タブへの切り替えなど似た処理も共有しない（ユーザー判断）。
- 2026-12-18: `launcher.html` の入力欄から `autofocus` 属性を外した（Biome の `noAutofocus`）。入力欄へのフォーカスは、`launcher.js` が起動時に呼ぶ `$q.focus()` と、ウィンドウがフォーカスを得たときの `$q.focus()` で行う。実機での確認が済むまでは仮の判断で、フォーカスが来なくなっていたら属性を戻すことを先に検討する。
- 2026-12-18: 候補リストの `<ul>` から `role="listbox"` を外した（Biome の `noNoninteractiveElementToInteractiveRole`）。行に `role="option"` も選択中の行を伝える属性も無く、リストボックスとしては元から成り立っていなかった。見た目とキー操作は変わらない。読み上げへの対応は本実装で作り直す。
- 2026-12-18: 純粋なロジックを `core/` に分けた。docs/design.md 追記 A の構成案（`src/` の下に `core/`・`platform/`・`ui/`・`content/`・`options/`）のうち、採ったのは `core/` だけ。`src/` は作らず（ビルドが無く、リポジトリのディレクトリをそのまま Chrome に読み込むため。共通の規約も `core/` を直下に置く）、`launcher.*`・`background.js`・`overlay-host.js`・`diag.*` は直下のままにした。これらを動かすと `manifest.json` の参照、`web_accessible_resources`、`overlay-host.js` が組み立てる iframe の URL、Service Worker からの相対 URL が一度に変わり、どれも実機でしか確かめられない。実機確認が済むまでは、動きが変わりうる移動を重ねない。`platform/`（chrome.* を呼ぶ層を別ファイルにする）も同じ理由で見送り、chrome.* の呼び出しは `launcher.js` と `background.js` に残した。
- 2026-12-18: 診断ページの計測用のブックマーク平坦化（`core/diag-report.js` の `flattenForTiming`）は、ランチャーのもの（`core/collect.js` の `flattenBookmarks`）とまとめなかった。ブックマークレットを除くかどうかと `bookmarkId` の有無が違い、まとめると診断ページの件数が変わるため。

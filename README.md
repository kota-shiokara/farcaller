# farcaller

Spotlight のように「ショートカット → 入力 → Enter」で、開いているタブやブックマークへ飛ぶ Chrome 拡張。

いまのコードは試作（2026-12-15 作成の `farcaller-spike`）を取り込んだもので、検証用の診断ページなどを含みます。

## 入っているもの

| ファイル                            | 内容                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `manifest.json`                     | MV3。ポップアップ、ショートカット 2 つ（`_execute_action` と `open-launcher`）。2026-12-15 に新しいタブの置き換えを外し、`scripting` / `activeTab` を追加                 |
| `overlay-host.js`                   | ページに注入する薄いホスト。背景マスクと iframe（launcher.html）を出し入れする                                                                                            |
| `core.js`                           | 検索ロジック（正規化・点数・統合・キーワード）。chrome.* を呼ばない                                                                                                       |
| `core.test.mjs`                     | `core.js` の単体テスト（search-ranking.md のテストケース）                                                                                                                |
| `launcher.{html,js,css}`            | ランチャー UI。`?mode=overlay`（ページ中央）/ `popup` / `window`（独立ウィンドウ）で共通                                                                                  |
| `background.js`                     | MRU 記録、タブ操作の代行、検証ログ。`open-launcher` で オーバーレイ → ポップアップ → 独立ウィンドウ の順に試す                                                            |
| （`background.js` / `launcher.js`） | 2026-12-16: ピン留めタブの固定時の URL を記録し、`⌥Enter` で戻す・`⌥⇧Enter` で今の URL を固定時の URL にする。専用ショートカット `reset-pinned`（キーは自分で割り当てる） |
| `diag.{html,js}`                    | 診断ページ（拡張の「オプション」から開く）。要検証項目をボタンで確かめ、Markdown でコピー                                                                                 |

ビルド不要・依存無し。

## 読み込み方

1. `chrome://extensions` を開き、右上の「デベロッパー モード」をオンにする
2. 「パッケージ化されていない拡張機能を読み込む」でこのディレクトリを選ぶ
3. `chrome://extensions/shortcuts` で「今のページの中央に検索窓を開く」に Cmd+T を割り当てる（macOS では、先にアプリのショートカットで Chrome の「新規タブ」を別キーに移しておく）
4. 拡張の「詳細」→「拡張機能のオプション」で診断ページを開く。ログ（「ログを表示」）に `open-launcher` がどの経路（overlay / popup / window）で開いたかが残る

既に読み込んである場合は、`chrome://extensions` で再読み込みする。権限（`scripting` / `activeTab`）が増えたので確認が出ることがある。

## 開発

```sh
npm install     # 最初に一度（検査の道具だけ。拡張の実行には不要）
npm run check   # manifest の検査・lint・型検査・テスト
npm run fix     # 整形と安全な lint 修正
npm test        # テストだけ
```

[chrome-extensions-virtual-monorepo](https://github.com/kota-shiokara/chrome-extensions-virtual-monorepo) の配下に clone して開発すると、共通の規約がエージェントに読み込まれます。

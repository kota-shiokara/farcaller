# 第2段階: 中央オーバーレイの仕組み（2026-12-15）

[ui-approaches.md](./ui-approaches.md) の結論「B（中央オーバーレイ）＋ 出せないページでは A（ポップアップ）→ C（独立ウィンドウ）」を、部品とやり取りの単位まで詰めたもの。
Chrome API の挙動は手元の知識で書いており、公式ドキュメントでは確認していない（要検証）。

## 1. 部品

| 部品                            | どこで動くか                                             | 役割                                                                         |
| ------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `background.js`（SW）           | 拡張                                                     | ショートカットを受け、オーバーレイ → ポップアップ → 独立ウィンドウの順に試す |
| `overlay-host.js`               | 対象ページ（コンテンツスクリプト、ISOLATED ワールド）    | 背景マスクと iframe を出し入れする。**検索ロジックは持たない**               |
| `launcher.html` + `launcher.js` | 拡張ページ（iframe / ポップアップ / 独立ウィンドウ共通） | 検索 UI 本体。`?mode=overlay                                                 | popup | window` で閉じ方だけ変える |

`overlay-host.js` を薄くするのは、ページ側に置くコードを減らすため（ページの CSS・JS と衝突する面を小さくし、ページから見える情報も減らす）。タブやブックマークの一覧は iframe の中の拡張ページだけが持ち、ページ側の JS からは読めない。

## 2. 起動の流れ

```
ショートカット（commands: "open-launcher"）
  │
  ▼
SW: chrome.commands.onCommand.addListener((command, tab) => ...)
  │
  ├─ 1) chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["overlay-host.js"] })
  │      → 成功: overlay-host がトグル（既に出ていれば閉じる、無ければ出す）
  │
  ├─ 2) 失敗（chrome:// / 新しいタブページ / ウェブストア / PDF など）
  │      → chrome.action.openPopup()
  │
  └─ 3) それも失敗
         → chrome.windows.getCurrent() で今のウィンドウの位置と大きさを取り、
           その中央に chrome.windows.create({ url: "launcher.html?mode=window", type: "popup", ... })
```

- 手順 3 で今のウィンドウの中央に出せば、`system.display` 権限を足さずにマルチディスプレイでもそれらしい位置になる（推測）。
- 手順 1 に必要な権限は `scripting` と、ショートカット押下で一時的に付く `activeTab`（要検証）。`host_permissions` は持たない。
- `_execute_action`（ポップアップ直開き）は使わない。ショートカットを SW で受けないと 1) を試せないため。ポップアップをツールバーアイコンのクリックで開く経路はそのまま残す。

### トグルと二重注入

`executeScript` はショートカットを押すたびに `overlay-host.js` を流し込む。スクリプトの先頭で、自分が既に入っているかを見る:

```js
// overlay-host.js（ISOLATED ワールドなので、この変数はページの JS からは見えない）
if (globalThis.__launcherHost) {
  globalThis.__launcherHost.toggle();
} else {
  globalThis.__launcherHost = createHost(); // 生成して open()
}
```

## 3. 画面の組み立て

```
<div id="launcher-host-xxxx">          ← ページ直下に1つだけ追加
  #shadow-root (closed)
    <div class="backdrop">              ← 画面全体、半透明。クリックで閉じる
    <iframe src="chrome-extension://<id>/launcher.html?mode=overlay"
            class="panel">              ← 中央上寄り（上から 20vh）、幅 640px 程度
</div>
```

- Shadow DOM（closed）に入れて、ページの CSS が当たらないようにする。`z-index` は最大値、`all: initial` でリセット。
- `launcher.html` は `web_accessible_resources` に登録する。その際 `matches` は `<all_urls>` が必要になるが、これは「ページがこの URL を読み込めるか」の宣言で、拡張がページに手を出す権限ではない（理解のつもりだが要検証）。
- iframe を読み込める URL を知ったページは、拡張が入っていることを検知できる（拡張 ID がばれる）。`use_dynamic_url: true` で軽減できる（要検証）。

## 4. やり取り（iframe ⇄ overlay-host）

`window.postMessage` を使う。送り先と送り元を必ず確かめる。

| 向き          | type              | 中身         | 意味                                          |
| ------------- | ----------------- | ------------ | --------------------------------------------- |
| iframe → host | `launcher:ready`  | —            | 描画できた。host が iframe にフォーカスを移す |
| iframe → host | `launcher:close`  | —            | 閉じてほしい（Esc、選択完了後）               |
| iframe → host | `launcher:resize` | `{ height }` | 候補数に応じて iframe の高さを変える          |
| host → iframe | `launcher:focus`  | —            | 再表示時に入力欄へフォーカスし、入力を全選択  |

- host 側は `event.origin === "chrome-extension://" + chrome.runtime.id` と `event.source === iframe.contentWindow` の両方を確かめる。
- iframe 側は host に送るだけで、host からの指示は `launcher:focus` だけにする（ページ側から検索内容を操作できないようにする）。

## 5. 閉じる・切り替えるときの順序

**タブを切り替える前にオーバーレイを閉じる。** 閉じずに切り替えると、元のタブに検索窓が出たまま残る。

```
Enter（タブ行）
  1. iframe → host: launcher:close   … host は即座に要素を外す
  2. iframe（まだ生きている間に）: chrome.tabs.update / chrome.windows.update
```

- 2. の前に iframe が外されると、iframe 内の JS が止まって切り替えが実行されない恐れがある。そのため実際には **先に SW へ「このタブに切り替えて」と `chrome.runtime.sendMessage` で頼み、その後で close を送る** のが安全（推測）。SW なら iframe が消えても処理が続く。
- 新しいタブで開く場合も同じく SW に任せる。
- そのほか閉じるきっかけ: 背景クリック、ページの `visibilitychange`（hidden）、ページ遷移。

## 6. フォーカス（一番怪しいところ）

- 期待: `launcher:ready` を受けた host が `iframe.focus()` → iframe 内で入力欄に `focus()`。
- 心配:
  - ページ側の JS がフォーカスを奪い返す（エディタ系の画面など）。
  - キー入力がページのショートカットに先に取られる（iframe にフォーカスが移っていれば起きないはず）。
- 対策案: 失敗が多いサイトでは、ユーザーが設定で「このサイトではポップアップを使う」に切り替えられるようにする（ホスト名のリストを `storage.local` に持つ）。SW は 1) を飛ばして 2) に行く。

## 7. 要検証（この文書分）

1. `commands.onCommand` のハンドラ内で `activeTab` が付与され、`scripting.executeScript` が通るか
2. `chrome.action.openPopup()` を onCommand から呼べるか（使える Chrome バージョン、ユーザー操作の扱い）
3. `web_accessible_resources` の `use_dynamic_url` の効果
4. ページの CSP（`frame-src` / `child-src`）が拡張の iframe を止めることがあるか
5. iframe へのフォーカス移動がどの程度うまくいくか（Gmail、Google ドキュメント、GitHub、Notion で試す）

## 更新履歴

- 2026-12-15: 初版。

## 2026-12-15 追記: この計画は保留

Cmd+T で新しいタブをランチャーにする方式（[cmd-t-newtab.md](./cmd-t-newtab.md)）を本命にしたため、このオーバーレイ計画は保留にした。新しいタブ方式でフォーカスの問題が解けなかったときに再開する。内容は消さずに残す。

## 2026-12-15 追記（2）: 保留を解除、主方式に戻す

spike で「新しいタブ＝ランチャー」を試したところ、ユーザーの好みは「今のページの上に Spotlight が出て、結果次第で新しいタブ」だった。Cmd+T は拡張のショートカットに割り当てられることも分かった。そのため、このオーバーレイ計画を **主方式に戻す**。経緯と、Cmd+T で Chrome 自身の新しいタブも開いてしまう問題の対策は [cmd-t-newtab.md](./cmd-t-newtab.md) の 2026-12-15 追記を参照。

- 2章の「`_execute_action` は使わない、独自コマンドを SW で受ける」はそのまま。独自コマンドの既定キーを Cmd+T にする。
- 2章のフォールバック先 2)（`openPopup()`）は、spike で onCommand から呼べたらしいと分かった（ただしすぐ閉じた。原因は Chrome の新しいタブにフォーカスを奪われたため、と解釈）。

## 2026-12-15 追記（3）: spike に実装した

- この文書の 1〜6章の設計どおりに spike に実装した → [spike-2026-12-15.md](./spike-2026-12-15.md) 4章。
- 実装して変えた・足した点:
  - 2章: `chrome://` やウェブストアなど、注入できないと分かっているページは URL で先に判定し、オーバーレイを試さずポップアップへ行く。
  - 3章: `web_accessible_resources` には `launcher.html` だけを登録すればよかった（その中から読み込む JS・CSS は拡張自身のオリジンなので不要、という理解。要確認）。`use_dynamic_url` は試していない。
  - 5章: 切り替えは SW に頼んで完了を待ってから close を送る形にした。切り替え後に元のタブが隠れたときは `visibilitychange` でも閉じるので、取り残されない。
  - 6章: ページ側でも Esc を拾うようにした（フォーカスが iframe に移らなかったときの逃げ道）。
  - iframe の高さは中身に合わせて伸ばすので、中のリストの上限を `vh` で書くと循環して潰れる。固定値にする。
- フォーカスの検証（7章の 5）は、同じオリジンのモックでは問題なかった。本物のオリジン違いの iframe では未確認。

## 2026-12-15 追記（4）: フォールバックの順番を確定

- 中央に出せないページ（`chrome://`・Chrome 標準の新しいタブ・ウェブストアなど）では **ポップアップを出す**、で確定（ユーザー判断）。2章の順番（オーバーレイ → ポップアップ → 独立ウィンドウ）は変えない。
- 見た目を揃えるために独立ウィンドウを先に使う案は採らなかった。

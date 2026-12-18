// node --test で実行。search-ranking.md 4章のテストケース。

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildSearchUrl,
  DEFAULT_KEYWORDS,
  findKeyword,
  isDrifted,
  looksLikeUrl,
  merge,
  norm,
  prepare,
  rank,
  urlKey,
} from "./core.js";

/** @typedef {import("./core.js").TabItem} TabItem */
/** @typedef {import("./core.js").BookmarkItem} BookmarkItem */
/** @typedef {import("./core.js").Prepared} Prepared */

let nextId = 1;
/**
 * @param {string} title
 * @param {string} url
 * @param {Partial<TabItem>} [extra]
 * @returns {TabItem & Prepared}
 */
const tab = (title, url, extra = {}) =>
  prepare({ kind: "tab", title, url, tabId: nextId++, ...extra });
/**
 * @param {string} title
 * @param {string} url
 * @param {string[]} [folderPath]
 * @returns {BookmarkItem & Prepared}
 */
const bm = (title, url, folderPath = ["ブックマークバー"]) =>
  prepare({ kind: "bookmark", title, url, folderPath });

test("正規化: 全角・半角カナ・カタカナ→ひらがな", () => {
  assert.equal(norm("ｶﾚﾝﾀﾞｰ"), "かれんだー");
  assert.equal(norm("カレンダー"), "かれんだー");
  assert.equal(norm("ＧｉｔＨｕｂ　Ｄｏｃｓ"), "github docs");
});

test("URL キー: fragment と末尾スラッシュを無視、クエリは区別", () => {
  assert.equal(urlKey("https://Example.com/a/#x"), urlKey("https://example.com/a"));
  assert.notEqual(urlKey("https://example.com/?id=1"), urlKey("https://example.com/?id=2"));
});

test("gh で GitHub のタブが先頭", () => {
  const items = [
    tab("GitHub", "https://github.com/"),
    bm("Gather notes", "https://gather.example/"),
  ];
  assert.equal(rank(items, "gh")[0].item.title, "GitHub");
});

test("カレ / かれ / ｶﾚ で Google カレンダー", () => {
  const items = [
    bm("Google カレンダー", "https://calendar.google.com/"),
    bm("Gmail", "https://mail.google.com/"),
  ];
  for (const q of ["カレ", "かれ", "ｶﾚ"])
    assert.equal(rank(items, q)[0].item.title, "Google カレンダー", q);
});

test("フォルダ名とタイトルの AND", () => {
  const items = [
    bm("設計メモ", "https://wiki.example/1", ["ブックマークバー", "仕事", "ドキュメント"]),
    bm("設計の本", "https://shop.example/2", ["ブックマークバー", "趣味"]),
  ];
  const r = rank(items, "仕事 設計");
  assert.equal(r.length, 1);
  assert.equal(r[0].item.title, "設計メモ");
});

test("同じ URL のタブとブックマークは1行（★付きタブ）", () => {
  const t = tab("Spec page", "https://wiki.example/spec#top");
  const b = bm("仕様書", "https://wiki.example/spec");
  const items = merge([t], [b]);
  assert.equal(items.length, 1);
  assert.equal(items[0].alsoBookmarked, true);
  prepare(items[0]); // altTitle を反映
  assert.equal(rank(items, "仕様書")[0].item.kind, "tab"); // ブックマーク名でもタブが引ける
});

test("今見ているタブは下がる", () => {
  const a = tab("Design doc", "https://docs.example/a");
  const b = tab("Design doc v2", "https://docs.example/b");
  const r = rank([a, b], "design doc", { activeTabId: a.tabId });
  assert.equal(r[0].item.tabId, b.tabId);
});

test("react: 先頭一致のブックマーク vs 単語頭一致のタブ（MRU 無しならブックマーク）", () => {
  const items = [
    bm("React Docs", "https://react.dev/"),
    tab(
      "Issue · facebook/create-react-app",
      "https://github.com/facebook/create-react-app/issues/1",
    ),
  ];
  assert.equal(rank(items, "react")[0].item.title, "React Docs");
});

test("react: そのタブが MRU 先頭なら逆転する（文書で揺れているケースの現状確認）", () => {
  const t = tab(
    "Issue · facebook/create-react-app",
    "https://github.com/facebook/create-react-app/issues/1",
  );
  const items = [bm("React Docs", "https://react.dev/"), t];
  const r = rank(items, "react", { mruRank: new Map([[t.tabId, 0]]) });
  assert.equal(r[0].item.kind, "tab");
});

test("空入力は MRU 順のタブ（今のタブを除く）", () => {
  const a = tab("A", "https://a.example/");
  const b = tab("B", "https://b.example/");
  const c = tab("C", "https://c.example/");
  const r = rank([a, b, c, bm("X", "https://x.example/")], "", {
    activeTabId: a.tabId,
    mruRank: new Map([
      [a.tabId, 0],
      [c.tabId, 1],
      [b.tabId, 2],
    ]),
  });
  assert.deepEqual(
    r.map((x) => x.item.title),
    ["C", "B"],
  );
});

test("ホスト絞り込み（サイト内検索モード中）", () => {
  const items = [
    bm("react repo", "https://github.com/facebook/react"),
    bm("react docs", "https://react.dev/"),
  ];
  const r = rank(items, "react", { hostFilter: "github.com" });
  assert.deepEqual(
    r.map((x) => x.item.title),
    ["react repo"],
  );
});

test("キーワード: 完全一致のときだけ", () => {
  assert.equal(findKeyword("yt", DEFAULT_KEYWORDS)?.name, "YouTube");
  assert.equal(findKeyword("y", DEFAULT_KEYWORDS), null);
  assert.equal(findKeyword("yt 猫", DEFAULT_KEYWORDS), null);
  const yt = DEFAULT_KEYWORDS[1];
  assert.ok(yt.kind === "search");
  assert.equal(
    buildSearchUrl(yt, "猫 動画"),
    "https://www.youtube.com/results?search_query=%E7%8C%AB%20%E5%8B%95%E7%94%BB",
  );
  assert.throws(() => buildSearchUrl({ urlTemplate: "javascript:alert(%s)" }, "x"));
});

test("URL らしさ", () => {
  assert.ok(looksLikeUrl("example.co.jp/path"));
  assert.ok(looksLikeUrl("https://x"));
  assert.ok(looksLikeUrl("localhost.test:8080"));
  assert.ok(!looksLikeUrl("react docs"));
  assert.ok(!looksLikeUrl("node.js 入門"));
});

test("固定時の URL からのずれ: オリジンが変わったときだけ", () => {
  assert.equal(
    isDrifted("https://x.cybozu.com/g/portal", "https://x.cybozu.com/g/schedule"),
    false,
  );
  assert.equal(
    isDrifted("https://x.cybozu.com/g/portal", "https://teams.microsoft.com/l/meetup-join/1"),
    true,
  );
  assert.equal(isDrifted(undefined, "https://a.example/"), false);
});

test("空入力: 移っていないピン留めタブは後ろ、移ったピン留めタブは下げない", () => {
  const pinnedStay = tab("Portal", "https://x.cybozu.com/g/portal", {
    pinned: true,
    drifted: false,
  });
  const pinnedMoved = tab("Teams", "https://teams.microsoft.com/l/1", {
    pinned: true,
    drifted: true,
  });
  const normal = tab("Docs", "https://docs.example/");
  const r = rank([pinnedStay, pinnedMoved, normal], "", {
    mruRank: new Map([
      [pinnedStay.tabId, 0],
      [pinnedMoved.tabId, 1],
      [normal.tabId, 2],
    ]),
  });
  assert.deepEqual(
    r.map((x) => x.item.title),
    ["Teams", "Docs", "Portal"],
  );
});

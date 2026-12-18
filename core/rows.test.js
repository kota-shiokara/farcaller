// node --test で実行。候補リストの行の組み立てと、行に出す文言。

import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_KEYWORDS } from "./keyword.js";
import { prepare } from "./merge.js";
import {
  buildRows,
  describeRow,
  firstSelectable,
  highlightMarks,
  nextSelectable,
  pinnedKeyHint,
} from "./rows.js";

/** @typedef {import("./types.js").LauncherTab} LauncherTab */
/** @typedef {import("./types.js").Row} Row */
/** @typedef {import("./types.js").Keyword} Keyword */

let nextId = 1;
/**
 * @param {string} title
 * @param {string} url
 * @param {Partial<LauncherTab>} [extra]
 */
const tab = (title, url, extra = {}) =>
  prepare({
    kind: /** @type {const} */ ("tab"),
    title,
    url,
    tabId: nextId++,
    windowId: 1,
    index: 0,
    ...extra,
  });
/**
 * @param {string} title
 * @param {string} url
 * @param {string[]} [folderPath]
 */
const bm = (title, url, folderPath = ["ブックマークバー"]) =>
  prepare({ kind: /** @type {const} */ ("bookmark"), title, url, folderPath });

const github = tab("GitHub", "https://github.com/");
const ytTab = tab("猫の動画 - YouTube", "https://www.youtube.com/watch?v=1");
const docs = bm("猫の飼い方", "https://docs.example/cat");
const items = [github, ytTab, docs];

/**
 * @param {string} text
 * @param {Keyword | null} [chip]
 * @param {string} [prevHost]
 */
const rowsFor = (text, chip = null, prevHost = "") =>
  buildRows({
    text,
    chip,
    items,
    keywords: DEFAULT_KEYWORDS,
    prevHost,
    rankOpts: { mruRank: new Map([[github.tabId, 0]]), activeTabId: null },
  });
/** @param {Row[]} rows */
const types = (rows) => rows.map((r) => r.type);
/** @param {string} keyword */
const kwOf = (keyword) => {
  const kw = DEFAULT_KEYWORDS.find((k) => k.keyword === keyword);
  assert.ok(kw);
  return kw;
};

test("行: 空入力はタブだけ（ウェブ検索の行は出さない）", () => {
  const rows = rowsFor("");
  assert.deepEqual(types(rows), ["item", "item"]);
  assert.ok(rows.every((r) => r.type === "item" && r.item.kind === "tab"));
});

test("行: 語を打つと、候補のあとにウェブ検索、前のタブがあればサイト内検索", () => {
  assert.deepEqual(types(rowsFor("猫")), ["item", "item", "web"]);
  const rows = rowsFor("猫", null, "example.com");
  assert.deepEqual(types(rows), ["item", "item", "web", "site"]);
  assert.deepEqual(rows.at(-1), { type: "site", text: "猫", host: "example.com" });
});

test("行: キーワードと完全一致したら、Tab の案内を先頭に出す", () => {
  const rows = rowsFor("yt");
  assert.deepEqual(rows[0], { type: "hint", text: "Tab キーで「YouTube」を検索" });
  assert.deepEqual(rowsFor("t")[0], { type: "hint", text: "Tab キーで「タブ」に絞り込み" });
});

test("行: URL らしい入力には「この URL を開く」行。スキームが無ければ https を補う", () => {
  assert.deepEqual(rowsFor("example.co.jp/path")[0], {
    type: "url",
    url: "https://example.co.jp/path",
  });
  assert.deepEqual(rowsFor("http://a.example/ ")[0], { type: "url", url: "http://a.example/" });
});

test("行: サイト内検索モードは、検索の行とそのサイトの候補だけ", () => {
  const yt = kwOf("yt");
  assert.deepEqual(rowsFor("", yt), []);
  const rows = rowsFor("猫", yt);
  assert.deepEqual(types(rows), ["kwsearch", "item"]);
  assert.deepEqual(rows[0], { type: "kwsearch", kw: yt, text: "猫" });
  assert.ok(rows[1].type === "item" && rows[1].item === ytTab);
});

test("行: 絞り込みモードは種類で絞り、案内・URL・ウェブ検索の行は出さない", () => {
  const rows = rowsFor("猫", kwOf("b"), "example.com");
  assert.deepEqual(types(rows), ["item"]);
  assert.ok(rows[0].type === "item" && rows[0].item === docs);
  // モード中はキーワードと同じ入力でも案内を出さない
  assert.ok(!types(rowsFor("yt", kwOf("t"))).includes("hint"));
});

test("選択: 案内の行は選ばない。上下は端で回り、案内を飛ばす", () => {
  /** @type {Row[]} */
  const rows = [
    { type: "hint", text: "案内" },
    { type: "web", text: "a" },
    { type: "web", text: "b" },
  ];
  assert.equal(firstSelectable(rows), 1);
  assert.equal(firstSelectable([{ type: "hint", text: "案内" }]), -1);
  assert.equal(firstSelectable([]), -1);
  assert.equal(nextSelectable(rows, 1, 1), 2);
  assert.equal(nextSelectable(rows, 2, 1), 1); // 案内を飛ばして先頭の候補へ
  assert.equal(nextSelectable(rows, 1, -1), 2);
  assert.equal(nextSelectable([], 0, 1), null);
});

test("行の文言: タブはホストとウィンドウ名、ブックマークはフォルダの道筋", () => {
  const labels = new Map([[1, "ウィンドウ 1"]]);
  assert.deepEqual(describeRow({ type: "item", item: github, score: 1 }, labels), {
    icon: { pageUrl: "https://github.com/" },
    title: "GitHub",
    sub: "github.com · ウィンドウ 1",
    badge: "タブ",
  });
  assert.equal(describeRow({ type: "item", item: github, score: 1 }, new Map()).sub, "github.com");
  const folder = bm("設計メモ", "https://wiki.example/1", ["ブックマークバー", "仕事"]);
  assert.deepEqual(describeRow({ type: "item", item: folder, score: 1 }, labels), {
    icon: { pageUrl: "https://wiki.example/1" },
    title: "設計メモ",
    sub: "wiki.example · ブックマークバー / 仕事",
    badge: "ブックマーク",
  });
});

test("行の文言: ★・ピン留め・固定時から移動・音の印", () => {
  const t = tab("Teams", "https://teams.microsoft.com/l/1", {
    pinned: true,
    drifted: true,
    homeUrl: "https://portal.example.com/portal",
    audible: true,
    alsoBookmarked: true,
  });
  const v = describeRow({ type: "item", item: t, score: 1 }, undefined);
  assert.equal(v.badge, "タブ★ 📌 固定時から移動 🔊");
  assert.equal(v.sub, "teams.microsoft.com · ホーム: portal.example.com/portal");
  // タイトルが無ければ URL を出す
  const untitled = tab("", "https://a.example/");
  assert.equal(
    describeRow({ type: "item", item: untitled, score: 1 }, undefined).title,
    "https://a.example/",
  );
});

test("行の文言: サイト内検索・URL・ウェブ検索・このサイト内を検索", () => {
  const yt = kwOf("yt");
  assert.ok(yt.kind === "search");
  assert.deepEqual(describeRow({ type: "kwsearch", kw: yt, text: "猫" }, undefined), {
    icon: { pageUrl: "https://www.youtube.com/results?search_query=" },
    title: "YouTube で「猫」を検索",
    sub: "https://www.youtube.com/results?search_query=%E7%8C%AB",
    badge: "サイト内検索",
  });
  assert.deepEqual(describeRow({ type: "url", url: "https://a.example/" }, undefined), {
    icon: { text: "↗" },
    title: "https://a.example/",
    sub: "この URL を開く",
    badge: "URL",
  });
  assert.deepEqual(describeRow({ type: "web", text: "猫" }, undefined), {
    icon: { text: "🔍" },
    title: "「猫」をウェブで検索",
    sub: "既定の検索エンジン",
    badge: "検索",
  });
  assert.deepEqual(describeRow({ type: "site", text: "猫", host: "a.example" }, undefined), {
    icon: { text: "🔍" },
    title: "a.example 内で「猫」を検索",
    sub: "site:a.example 猫",
    badge: "検索",
  });
});

test("強調: 正規化して一致した元の文字に印が付く", () => {
  /** @param {string} title @param {string} query */
  const marked = (title, query) =>
    (highlightMarks(title, query) ?? [])
      .filter((m) => m.on)
      .map((m) => m.ch)
      .join("");
  assert.equal(highlightMarks("GitHub", "  "), null);
  assert.equal(marked("Google カレンダー", "かれ"), "カレ");
  assert.equal(marked("ＧｉｔＨｕｂ Docs", "git docs"), "ＧｉｔDocs");
  assert.equal(marked("GitHub", "zzz"), "");
  // 印の付かない文字も含めて、元の文字を 1 つずつ返す
  assert.equal((highlightMarks("ｶﾚﾝﾀﾞｰ", "かれ") ?? []).map((m) => m.ch).join(""), "ｶﾚﾝﾀﾞｰ");
});

test("案内: ピン留めタブの行だけに、固定時の URL の操作を出す", () => {
  assert.equal(pinnedKeyHint(undefined), null);
  assert.equal(pinnedKeyHint({ type: "web", text: "a" }), null);
  assert.equal(pinnedKeyHint({ type: "item", item: github, score: 1 }), null);
  const withHome = tab("P", "https://p.example/", { pinned: true, homeUrl: "https://p.example/" });
  assert.equal(
    pinnedKeyHint({ type: "item", item: withHome, score: 1 }),
    "⌥Enter: 固定時の URL に戻して切り替え · ⌥⇧Enter: 今の URL を固定時の URL にする",
  );
  const noHome = tab("P", "https://p.example/", { pinned: true });
  assert.equal(
    pinnedKeyHint({ type: "item", item: noHome, score: 1 }),
    "⌥⇧Enter: 今の URL を固定時の URL にする（まだ記録が無い）",
  );
});

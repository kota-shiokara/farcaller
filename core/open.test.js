// node --test で実行。選んだ行をどう開くかの判断。

import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_KEYWORDS } from "./keyword.js";
import { prepare } from "./merge.js";
import { fallbackWindowBounds, fallbackWindowUrl, planExecute, searchQuery } from "./open.js";

/** @typedef {import("./types.js").LauncherTab} LauncherTab */
/** @typedef {import("./types.js").Row} Row */

const none = { cmd: false, shift: false, alt: false };
const cmd = { ...none, cmd: true };
const shift = { ...none, shift: true };
const alt = { ...none, alt: true };
const altShift = { ...none, alt: true, shift: true };

/**
 * @param {Partial<LauncherTab>} [extra]
 * @returns {Row & { type: "item" }}
 */
const tabRow = (extra = {}) => ({
  type: "item",
  score: 1,
  item: prepare({
    kind: /** @type {const} */ ("tab"),
    title: "Docs",
    url: "https://docs.example/",
    tabId: 5,
    windowId: 2,
    index: 0,
    ...extra,
  }),
});
/** @type {Row} */
const bmRow = {
  type: "item",
  score: 1,
  item: prepare({ kind: /** @type {const} */ ("bookmark"), title: "B", url: "https://b.example/" }),
};

test("実行: 行が無い・案内の行は何もしない", () => {
  assert.deepEqual(planExecute(undefined, none, false), { do: "none" });
  assert.deepEqual(planExecute({ type: "hint", text: "案内" }, none, false), { do: "none" });
});

test("実行: タブ行は切り替え。Cmd か Shift を押すと同じ URL を開く", () => {
  assert.deepEqual(planExecute(tabRow(), none, false), { do: "switch", tabId: 5, windowId: 2 });
  assert.deepEqual(planExecute(tabRow(), none, true), { do: "switch", tabId: 5, windowId: 2 });
  const url = "https://docs.example/";
  assert.deepEqual(planExecute(tabRow(), cmd, false), { do: "open", url, where: "newTab" });
  assert.deepEqual(planExecute(tabRow(), cmd, true), { do: "open", url, where: "current" });
  assert.deepEqual(planExecute(tabRow(), shift, false), { do: "open", url, where: "newWindow" });
});

test("実行: ブックマーク行の開き方（newtab かどうかと修飾キー）", () => {
  const url = "https://b.example/";
  assert.deepEqual(planExecute(bmRow, none, false), { do: "open", url, where: "newTab" });
  assert.deepEqual(planExecute(bmRow, cmd, false), { do: "open", url, where: "newTab" });
  assert.deepEqual(planExecute(bmRow, shift, false), { do: "open", url, where: "newWindow" });
  assert.deepEqual(planExecute(bmRow, none, true), { do: "open", url, where: "current" });
  assert.deepEqual(planExecute(bmRow, cmd, true), { do: "open", url, where: "newTab" });
  assert.deepEqual(planExecute(bmRow, shift, true), { do: "open", url, where: "newWindow" });
});

test("実行: URL の行・サイト内検索の行は URL を開く", () => {
  assert.deepEqual(planExecute({ type: "url", url: "https://a.example/" }, none, false), {
    do: "open",
    url: "https://a.example/",
    where: "newTab",
  });
  const yt = DEFAULT_KEYWORDS[1];
  assert.ok(yt.kind === "search");
  assert.deepEqual(planExecute({ type: "kwsearch", kw: yt, text: "猫" }, none, false), {
    do: "open",
    url: "https://www.youtube.com/results?search_query=%E7%8C%AB",
    where: "newTab",
  });
});

test("実行: ウェブ検索の行。このサイト内を検索は site: を付ける", () => {
  assert.deepEqual(planExecute({ type: "web", text: "猫" }, none, false), {
    do: "webSearch",
    text: "猫",
    where: "newTab",
  });
  assert.deepEqual(planExecute({ type: "site", text: "猫", host: "a.example" }, shift, true), {
    do: "webSearch",
    text: "site:a.example 猫",
    where: "newWindow",
  });
});

test("実行: ピン留めタブは ⌥Enter で固定時の URL に戻し、⌥⇧Enter で今の URL を固定時の URL にする", () => {
  const pinned = tabRow({ pinned: true, homeUrl: "https://home.example/" });
  assert.deepEqual(planExecute(pinned, alt, false), { do: "resetPinned", tabId: 5 });
  const set = planExecute(pinned, altShift, false);
  assert.ok(set.do === "setHome" && set.item === pinned.item);
});

test("実行: 固定時の URL の記録が無いピン留めタブの ⌥Enter、ピン留めでないタブの ⌥Enter は普通の切り替え", () => {
  const sw = { do: "switch", tabId: 5, windowId: 2 };
  assert.deepEqual(planExecute(tabRow({ pinned: true }), alt, false), sw);
  assert.deepEqual(planExecute(tabRow(), alt, false), sw);
  // ピン留めでないタブの ⌥⇧Enter は Shift 扱い（新しいウィンドウ）
  assert.deepEqual(planExecute(tabRow(), altShift, false), {
    do: "open",
    url: "https://docs.example/",
    where: "newWindow",
  });
});

test("実行: 開く URL が空のタブ行（Cmd 付き）は閉じるだけ", () => {
  assert.deepEqual(planExecute(tabRow({ url: "" }), cmd, false), { do: "close" });
});

test("検索の渡し方: このタブで開くのは current でタブが分かるときだけ", () => {
  assert.deepEqual(searchQuery("猫", "current", 7), { text: "猫", tabId: 7 });
  assert.deepEqual(searchQuery("猫", "current", null), { text: "猫", disposition: "NEW_TAB" });
  assert.deepEqual(searchQuery("猫", "newTab", 7), { text: "猫", disposition: "NEW_TAB" });
  assert.deepEqual(searchQuery("猫", "newWindow", 7), { text: "猫", disposition: "NEW_WINDOW" });
});

test("独立ウィンドウの位置: 元のウィンドウの左右中央、上から 15%", () => {
  assert.deepEqual(fallbackWindowBounds({ left: 100, top: 50, width: 1440, height: 900 }), {
    width: 720,
    height: 480,
    left: 460,
    top: 185,
  });
  // 元のウィンドウの位置や大きさが分からないとき
  assert.deepEqual(fallbackWindowBounds({}), { width: 720, height: 480, left: 0, top: 72 });
});

test("独立ウィンドウの URL: 元のタブとウィンドウを渡す", () => {
  assert.equal(fallbackWindowUrl(12, 3), "launcher.html?mode=window&tab=12&win=3");
  assert.equal(fallbackWindowUrl(undefined, 3), "launcher.html?mode=window&tab=&win=3");
});

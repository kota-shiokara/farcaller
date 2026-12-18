// node --test で実行。タブ・ブックマークを候補の形にする。

import assert from "node:assert/strict";
import { test } from "node:test";
import { flattenBookmarks, tabToItem, windowLabels } from "./collect.js";

test("ブックマークの平坦化: フォルダの道筋を持たせ、ブックマークレットは除く", () => {
  const tree = [
    {
      id: "0",
      title: "", // ルートは名前が無いので道筋に入らない
      children: [
        {
          id: "1",
          title: "ブックマークバー",
          children: [
            { id: "10", title: "GitHub", url: "https://github.com/" },
            { id: "11", title: "整形", url: "javascript:void(0)" },
            {
              id: "12",
              title: "仕事",
              children: [{ id: "120", title: "設計メモ", url: "https://wiki.example/1" }],
            },
            { id: "13", title: "空のフォルダ", children: [] },
          ],
        },
      ],
    },
  ];
  assert.deepEqual(flattenBookmarks(tree, [], []), [
    {
      kind: "bookmark",
      title: "GitHub",
      url: "https://github.com/",
      bookmarkId: "10",
      folderPath: ["ブックマークバー"],
    },
    {
      kind: "bookmark",
      title: "設計メモ",
      url: "https://wiki.example/1",
      bookmarkId: "120",
      folderPath: ["ブックマークバー", "仕事"],
    },
  ]);
});

test("タブ → 候補: ピン留めでなければ固定時の URL を持たない", () => {
  const t = {
    id: 5,
    title: "Docs",
    url: "https://docs.example/",
    windowId: 1,
    index: 3,
    pinned: false,
    audible: true,
  };
  assert.deepEqual(tabToItem(t, { 5: "https://other.example/" }), {
    kind: "tab",
    title: "Docs",
    url: "https://docs.example/",
    tabId: 5,
    windowId: 1,
    index: 3,
    pinned: false,
    audible: true,
    homeUrl: undefined,
    drifted: false,
  });
});

test("タブ → 候補: ピン留めタブは固定時の URL と、移ったかどうかを持つ", () => {
  const base = { id: 7, title: "Teams", windowId: 1, index: 0, pinned: true };
  const pinHome = { 7: "https://portal.example.com/portal" };
  const moved = tabToItem({ ...base, url: "https://teams.microsoft.com/l/1" }, pinHome);
  assert.equal(moved.homeUrl, "https://portal.example.com/portal");
  assert.equal(moved.drifted, true);
  const stay = tabToItem({ ...base, url: "https://portal.example.com/schedule" }, pinHome);
  assert.equal(stay.drifted, false);
  // 記録が無ければ、移ったとはみなさない
  assert.equal(tabToItem({ ...base, url: "https://a.example/" }, {}).drifted, false);
});

test("タブ → 候補: URL が無ければ読み込み中の URL、それも無ければ空文字", () => {
  const base = { id: 1, windowId: 1, index: 0, pinned: false };
  assert.equal(
    tabToItem({ ...base, pendingUrl: "https://a.example/" }, {}).url,
    "https://a.example/",
  );
  assert.equal(tabToItem(base, {}).url, "");
});

test("ウィンドウの名前: 出てきた順の番号。1 枚だけなら出さない", () => {
  assert.deepEqual(
    [...windowLabels([{ windowId: 900 }, { windowId: 300 }, { windowId: 900 }])],
    [
      [900, "ウィンドウ 1"],
      [300, "ウィンドウ 2"],
    ],
  );
  assert.equal(windowLabels([{ windowId: 900 }, { windowId: 900 }]).size, 0);
  assert.equal(windowLabels([]).size, 0);
});

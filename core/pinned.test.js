// node --test で実行。ピン留めタブの固定時の URL。

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPinHomeBackup, isDrifted, rebuildPinHome } from "./pinned.js";

test("固定時の URL からのずれ: オリジンが変わったときだけ", () => {
  assert.equal(
    isDrifted("https://portal.example.com/portal", "https://portal.example.com/schedule"),
    false,
  );
  assert.equal(
    isDrifted("https://portal.example.com/portal", "https://teams.microsoft.com/l/meetup-join/1"),
    true,
  );
  assert.equal(isDrifted(undefined, "https://a.example/"), false);
});

test("控え: ピン留めタブだけを、ウィンドウとピン留めの中での並び順で控える", () => {
  const wins = [
    {
      tabs: [
        { id: 1, pinned: true, url: "https://a.example/now" },
        { id: 2, pinned: true, url: "https://b.example/" },
        { id: 3, pinned: false, url: "https://c.example/" },
      ],
    },
    { tabs: [{ id: 4, pinned: true, url: "https://d.example/" }] },
    {},
  ];
  // 記録の無いピン留めタブ（id 2）と、ピン留めでないタブ（id 3）の記録は控えに入らない
  const pinHome = { 1: "https://a.example/home", 3: "https://c.example/", 4: "https://d.example/" };
  assert.deepEqual(buildPinHomeBackup(wins, pinHome), [
    { windowIndex: 0, pinnedIndex: 0, homeUrl: "https://a.example/home" },
    { windowIndex: 1, pinnedIndex: 0, homeUrl: "https://d.example/" },
  ]);
});

test("突き合わせ: 今の記録 → 並び順の控え → 今の URL の順に使う", () => {
  const wins = [
    {
      tabs: [
        { id: 10, pinned: true, url: "https://a.example/moved" },
        { id: 11, pinned: true, url: "https://b.example/moved" },
        { id: 12, pinned: true, url: "https://c.example/" },
        { id: 13, pinned: false, url: "https://x.example/" },
      ],
    },
    { tabs: [{ id: 20, pinned: true, pendingUrl: "https://d.example/loading" }] },
  ];
  const backup = [
    { windowIndex: 0, pinnedIndex: 0, homeUrl: "https://a.example/backup" },
    { windowIndex: 0, pinnedIndex: 1, homeUrl: "https://b.example/backup" },
  ];
  const current = { 10: "https://a.example/session" };
  assert.deepEqual(rebuildPinHome(wins, backup, current), {
    pinHome: {
      10: "https://a.example/session",
      11: "https://b.example/backup",
      12: "https://c.example/",
      20: "https://d.example/loading",
    },
    fromBackup: 1,
    fromCurrent: 2,
  });
});

test("突き合わせ: ID の無いタブは飛ばすが、並び順には数える", () => {
  const wins = [
    {
      tabs: [
        { pinned: true, url: "https://noid.example/" },
        { id: 2, pinned: true, url: "https://b.example/now" },
      ],
    },
  ];
  const backup = [{ windowIndex: 0, pinnedIndex: 1, homeUrl: "https://b.example/backup" }];
  assert.deepEqual(rebuildPinHome(wins, backup, {}), {
    pinHome: { 2: "https://b.example/backup" },
    fromBackup: 1,
    fromCurrent: 0,
  });
});

// node --test で実行。最近使ったタブの順。

import assert from "node:assert/strict";
import { test } from "node:test";
import { dropFromMru, mruOrder, mruRankOf, touchMru } from "./mru.js";

test("MRU: 触ったタブを先頭へ。重複させず、200 件まで", () => {
  assert.deepEqual(touchMru([1, 2, 3], 3), [3, 1, 2]);
  assert.deepEqual(touchMru([1, 2], 9), [9, 1, 2]);
  const long = Array.from({ length: 200 }, (_, i) => i);
  const next = touchMru(long, 999);
  assert.equal(next.length, 200);
  assert.equal(next[0], 999);
  assert.equal(next.at(-1), 198);
});

test("MRU: 閉じたタブを外す", () => {
  assert.deepEqual(dropFromMru([3, 1, 2], 1), [3, 2]);
  assert.deepEqual(dropFromMru([3, 1, 2], 9), [3, 1, 2]);
});

test("MRU の順: lastAccessed があればその新しい順、無ければ SW の記録", () => {
  const withLA = [
    { id: 1, lastAccessed: 100 },
    { id: 2, lastAccessed: 300 },
    { id: 3 }, // 無いタブは 0 扱いで最後
  ];
  assert.deepEqual(mruOrder(withLA, [3, 2, 1]), { hasLastAccessed: true, order: [2, 1, 3] });
  assert.deepEqual(mruOrder([{ id: 1 }, { id: 2 }], [2, 1]), {
    hasLastAccessed: false,
    order: [2, 1],
  });
});

test("MRU の順位: 自分のタブを除いて 0 から振る", () => {
  assert.deepEqual(
    [...mruRankOf([5, 7, 9], 7)],
    [
      [5, 0],
      [9, 1],
    ],
  );
  assert.deepEqual(
    [...mruRankOf([5, 7], null)],
    [
      [5, 0],
      [7, 1],
    ],
  );
});

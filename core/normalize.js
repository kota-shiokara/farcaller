// 文字列の正規化（docs/search-ranking.md 1章）。chrome.* も DOM も使わない。

/**
 * @param {string | null | undefined} s
 * @returns {string}
 */
export function norm(s) {
  if (!s) return "";
  let t = s.normalize("NFKC").toLowerCase();
  // カタカナ → ひらがな
  t = t.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  return t.replace(/\s+/g, " ").trim();
}

/**
 * @param {string} c 1 文字
 * @returns {"a" | "d" | "h" | "k" | "s" | "o"}
 */
function charClass(c) {
  if (/[a-z]/.test(c)) return "a";
  if (/[0-9]/.test(c)) return "d";
  if (/[ぁ-ゟ]/.test(c)) return "h"; // ひらがな（カタカナも正規化済み）
  if (/[一-鿿㐀-䶿]/.test(c)) return "k"; // 漢字
  if (/[\s\-_./:|・()[\]【】「」]/.test(c)) return "s";
  return "o";
}

// 単語の先頭位置の集合（区切り記号の直後、文字種が変わる位置）
/**
 * @param {string} f
 * @returns {number[]}
 */
export function wordStarts(f) {
  /** @type {number[]} */
  const starts = [];
  /** @type {ReturnType<typeof charClass>} */
  let prev = "s";
  for (let i = 0; i < f.length; i++) {
    const cls = charClass(f[i]);
    if (cls !== "s" && (prev === "s" || cls !== prev)) starts.push(i);
    prev = cls;
  }
  return starts;
}

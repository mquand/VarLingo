"use strict";

// Tách một identifier/path thành các token có thể tra từ điển.
// Hỗ trợ: snake_case, camelCase, PascalCase, acronym (fb_id -> fb, id),
// dot-path (shop_transaction.creator.name), và ký tự đặc biệt Elixir/Erlang (@, ?, !).

// Bao gồm '-' để hỗ trợ kebab-case (foo-bar, data-test-id).
// Trade-off: "a-b" không có space sẽ bị gộp thành 1 identifier (hiếm gặp hơn kebab-case).
const WORD_CHAR = /[A-Za-z0-9_@$?!.\-]/;

function isWordChar(ch) {
  return ch !== undefined && WORD_CHAR.test(ch);
}

// Tách 1 segment snake/camel thành các từ gốc.
// "shopTransaction" -> [shop, transaction]; "fbId" -> [fb, id]; "HTMLParser" -> [html, parser]
function splitSegment(seg) {
  if (!seg) return [];
  // snake/kebab trước
  const parts = seg.split(/[_\-]+/).filter(Boolean);
  const words = [];
  for (const part of parts) {
    // camelCase / PascalCase / acronym boundary
    const matches = part.match(/[A-Z]+(?![a-z])|[A-Z][a-z0-9]*|[a-z0-9]+/g);
    if (matches) words.push(...matches.map((w) => w.toLowerCase()));
    else if (part) words.push(part.toLowerCase());
  }
  return words;
}

// Parse toàn bộ identifier thành cấu trúc:
// { raw, path: [segment1, segment2...], segments: [{raw, words:[]}], words: [toàn bộ từ phẳng] }
function parseIdentifier(raw) {
  const cleaned = String(raw || "").replace(/^[.\-]+|[.\-]+$/g, "");
  const segments = cleaned
    .split(".")
    .map((s) => ({ raw: s, words: splitSegment(s) }))
    .filter((s) => s.raw.length > 0);

  const words = [];
  for (const seg of segments) words.push(...seg.words);

  return { raw: cleaned, path: segments.map((s) => s.raw), segments, words };
}

// Tìm từ tại vị trí con trỏ trong 1 dòng text thuần (dùng cho test / command không cần vscode)
function wordAt(text, character) {
  let start = character;
  let end = character;
  const leftOk = (ch) => isWordChar(ch) || ch === ".";
  const rightOk = (ch) => isWordChar(ch) || ch === ".";
  while (start > 0 && leftOk(text[start - 1])) start--;
  while (end < text.length && rightOk(text[end])) end++;
  const raw = text.slice(start, end).replace(/^[.\-]+|[.\-]+$/g, "");
  return raw ? { raw, start, end } : null;
}

module.exports = { parseIdentifier, splitSegment, wordAt, isWordChar };

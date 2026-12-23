"use strict";

const fs = require("fs");
const path = require("path");

// Override thủ công: overrides/<lang>.json — ưu tiên trước mọi provider API.
// Format giống từ điển cũ: { "words": { "order": "đơn hàng; thứ tự" } }
// Dùng để chốt nghĩa cho từ mà dịch máy hay ra sai (order → "đặt hàng").

const cache = new Map();

function overridesDir() {
  return path.join(__dirname, "..", "overrides");
}

function loadOverrides(lang) {
  if (cache.has(lang)) return cache.get(lang);
  let words = null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(overridesDir(), `${lang}.json`), "utf8"));
    words = raw.words || raw;
  } catch (e) { /* chưa có file override cho lang này */ }
  cache.set(lang, words);
  return words;
}

// Trả về mảng nghĩa hoặc null nếu không override.
// Không cache kết quả lookup để sửa file overrides/<lang>.json có tác dụng ngay
// (file chỉ được đọc 1 lần, nhưng từ điển nhỏ nên chấp nhận reload thủ công).
function lookup(lang, word) {
  const words = loadOverrides(lang);
  if (!words) return null;
  const v = words[word.toLowerCase()] ?? words[word];
  if (!v) return null;
  return Array.isArray(v) ? v : String(v).split(/[;|]/).map((s) => s.trim()).filter(Boolean);
}

module.exports = { lookup, overridesDir };

"use strict";

const https = require("https");
const fs = require("fs");
const path = require("path");
const os = require("os");
const dict = require("./dict");

// Provider:
//   "google"        - endpoint free không cần key (clients5.google.com)
//   "microsoft"     - Microsoft Translator, cần apiKey (free ~2M ký tự/tháng)
//   "deepl"         - DeepL, cần apiKey (free ~500k ký tự/tháng, key free đuôi :fx)
//   "google-cloud"  - Google Cloud Translation, cần apiKey
//
// opts: { provider, apiKey, region }
// Nếu provider cần key nhưng apiKey rỗng -> fallback về "google" free.

const FREE_ENDPOINT = "clients5.google.com";
const FREE_PATH = "/translate_a/t";

// ---------- HTTP helpers ----------

function httpRequest({ hostname, path: reqPath, method = "GET", headers = {}, body = null, timeout = 6000 }) {
  return new Promise((resolve) => {
    const req = https.request(
      { hostname, path: reqPath, method, headers, timeout },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on("timeout", () => { req.destroy(); resolve(null); });
    req.on("error", () => resolve(null));
    if (body) req.write(body);
    req.end();
  });
}

// ---------- Providers ----------

async function googleFree(word, lang) {
  const p = `${FREE_PATH}?client=dict-chrome-ex&sl=en&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(word)}`;
  const res = await httpRequest({ hostname: FREE_ENDPOINT, path: p });
  if (!res || res.status !== 200) return null;
  try {
    const data = JSON.parse(res.body);
    const text = Array.isArray(data) ? data.filter((s) => typeof s === "string").join("").trim() : "";
    return text || null;
  } catch (e) { return null; }
}

async function microsoft(word, lang, opts) {
  const pathQ = `/translate?api-version=3.0&to=${encodeURIComponent(lang)}&textType=plain`;
  const headers = {
    "Ocp-Apim-Subscription-Key": opts.apiKey,
    "Content-Type": "application/json; charset=utf-8",
  };
  if (opts.region) headers["Ocp-Apim-Subscription-Region"] = opts.region;
  const res = await httpRequest({
    hostname: "api.cognitive.microsofttranslator.com",
    path: pathQ,
    method: "POST",
    headers,
    body: JSON.stringify([{ Text: word }]),
  });
  if (!res || res.status !== 200) return null;
  try {
    const data = JSON.parse(res.body);
    const text = data?.[0]?.translations?.[0]?.text;
    return text ? String(text).trim() : null;
  } catch (e) { return null; }
}

async function deepl(word, lang, opts) {
  const isFree = opts.apiKey.endsWith(":fx");
  const host = isFree ? "api-free.deepl.com" : "api.deepl.com";
  const body = new URLSearchParams({
    auth_key: opts.apiKey,
    text: word,
    target_lang: lang.toUpperCase(),
  }).toString();
  const res = await httpRequest({
    hostname: host,
    path: "/v2/translate",
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res || res.status !== 200) return null;
  try {
    const data = JSON.parse(res.body);
    const text = data?.translations?.[0]?.text;
    return text ? String(text).trim() : null;
  } catch (e) { return null; }
}

async function googleCloud(word, lang, opts) {
  const res = await httpRequest({
    hostname: "translation.googleapis.com",
    path: `/language/translate/v2?key=${encodeURIComponent(opts.apiKey)}`,
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ q: word, target: lang, format: "text" }),
  });
  if (!res || res.status !== 200) return null;
  try {
    const data = JSON.parse(res.body);
    const text = data?.data?.translations?.[0]?.translatedText;
    return text ? String(text).trim() : null;
  } catch (e) { return null; }
}

const PROVIDERS = {
  google: { needsKey: false, fn: googleFree },
  microsoft: { needsKey: true, fn: microsoft },
  deepl: { needsKey: true, fn: deepl },
  "google-cloud": { needsKey: true, fn: googleCloud },
};

function resolveProvider(opts = {}) {
  const provider = PROVIDERS[opts.provider] ? opts.provider : "google";
  if (PROVIDERS[provider].needsKey && !opts.apiKey) return "google";
  return provider;
}

// ---------- Cache ----------

function cacheDir() {
  return path.join(os.tmpdir(), "varlingo-cache");
}

function cacheFile(cacheKey) {
  return path.join(cacheDir(), `${cacheKey}.json`);
}

const memCache = new Map();
const dirty = new Set();
let flushTimer = null;

function loadFileCache(cacheKey) {
  if (memCache.has(cacheKey)) return memCache.get(cacheKey);
  const map = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(cacheFile(cacheKey), "utf8"));
    for (const [k, v] of Object.entries(raw)) map.set(k, Array.isArray(v) ? v : [v]);
  } catch (e) { /* chưa có cache */ }
  memCache.set(cacheKey, map);
  return map;
}

function persist(cacheKey) {
  const map = memCache.get(cacheKey);
  if (!map) return;
  try {
    fs.mkdirSync(cacheDir(), { recursive: true });
    const obj = {};
    for (const [k, v] of map) obj[k] = v;
    fs.writeFileSync(cacheFile(cacheKey), JSON.stringify(obj));
    dirty.delete(cacheKey);
  } catch (e) { /* bỏ qua lỗi ghi */ }
}

function schedulePersist(cacheKey) {
  dirty.add(cacheKey);
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { for (const k of dirty) persist(k); }, 5000);
  if (flushTimer.unref) flushTimer.unref();
}

// ---------- API ----------

// Dịch 1 từ. Trả về { word, meanings: [], source: "<provider>"|"none" }
async function translateWord(lang, word, opts = {}) {
  word = String(word || "").toLowerCase();
  if (!word) return { word, meanings: [], source: "none" };

  // Override thủ công luôn thắng, không qua cache/API
  const override = dict.lookup(lang, word);
  if (override && override.length) {
    return { word, meanings: override, source: "override" };
  }

  const provider = resolveProvider(opts);
  const cacheKey = `${provider}:${lang}`;
  const cache = loadFileCache(cacheKey);
  if (cache.has(word)) {
    const meanings = cache.get(word);
    return { word, meanings, source: meanings.length ? provider : "none" };
  }

  const text = await PROVIDERS[provider].fn(word, lang, opts);
  // Provider đôi khi echo nguyên từ khi không dịch được -> coi như miss
  const meanings = text && text.toLowerCase() !== word ? [text] : [];
  cache.set(word, meanings);
  schedulePersist(cacheKey);
  return { word, meanings, source: meanings.length ? provider : "none" };
}

// Song song tối đa `concurrency` request, giữ nguyên thứ tự kết quả.
async function translateWords(lang, words, opts = {}, concurrency = 4) {
  const out = new Array(words.length);
  let i = 0;
  async function worker() {
    while (i < words.length) {
      const idx = i++;
      out[idx] = await translateWord(lang, words[idx], opts);
    }
  }
  const n = Math.min(concurrency, words.length);
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

// Dịch nguyên cụm text (bôi đen nhiều từ/cả câu) — không tách từ.
// Cache key có prefix "text:" để không đụng cache từ đơn.
async function translateText(lang, text, opts = {}) {
  text = String(text || "").trim();
  if (!text) return { text, translation: "", source: "none" };

  const provider = resolveProvider(opts);
  const cacheKey = `${provider}:${lang}`;
  const cache = loadFileCache(cacheKey);
  const key = `text:${text.toLowerCase()}`;
  if (cache.has(key)) {
    const meanings = cache.get(key);
    return { text, translation: meanings[0] || "", source: meanings.length ? provider : "none" };
  }

  const translated = await PROVIDERS[provider].fn(text, lang, opts);
  const ok = translated && translated.toLowerCase() !== text.toLowerCase();
  cache.set(key, ok ? [translated] : []);
  schedulePersist(cacheKey);
  return { text, translation: ok ? translated : "", source: ok ? provider : "none" };
}

module.exports = { translateWord, translateWords, translateText, PROVIDERS: Object.keys(PROVIDERS) };

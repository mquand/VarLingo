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

// ---------- Batch providers (1 request / nhiều từ) ----------

async function googleFreeBatch(words, lang) {
  const qs = words.map((w) => `q=${encodeURIComponent(w)}`).join("&");
  const p = `${FREE_PATH}?client=dict-chrome-ex&sl=en&tl=${encodeURIComponent(lang)}&${qs}`;
  const res = await httpRequest({ hostname: FREE_ENDPOINT, path: p });
  if (!res || res.status !== 200) return null;
  try {
    const data = JSON.parse(res.body);
    // Trả mảng string theo đúng thứ tự q
    return Array.isArray(data) && data.every((s) => typeof s === "string") ? data : null;
  } catch (e) { return null; }
}

async function microsoftBatch(words, lang, opts) {
  const headers = {
    "Ocp-Apim-Subscription-Key": opts.apiKey,
    "Content-Type": "application/json; charset=utf-8",
  };
  if (opts.region) headers["Ocp-Apim-Subscription-Region"] = opts.region;
  const res = await httpRequest({
    hostname: "api.cognitive.microsofttranslator.com",
    path: `/translate?api-version=3.0&to=${encodeURIComponent(lang)}&textType=plain`,
    method: "POST",
    headers,
    body: JSON.stringify(words.map((w) => ({ Text: w }))),
  });
  if (!res || res.status !== 200) return null;
  try {
    const data = JSON.parse(res.body);
    if (!Array.isArray(data) || data.length !== words.length) return null;
    return data.map((x) => x?.translations?.[0]?.text ?? "");
  } catch (e) { return null; }
}

async function deeplBatch(words, lang, opts) {
  const isFree = opts.apiKey.endsWith(":fx");
  const host = isFree ? "api-free.deepl.com" : "api.deepl.com";
  const body = [
    `auth_key=${encodeURIComponent(opts.apiKey)}`,
    ...words.map((w) => `text=${encodeURIComponent(w)}`),
    `target_lang=${encodeURIComponent(lang.toUpperCase())}`,
  ].join("&");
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
    const arr = data?.translations;
    if (!Array.isArray(arr) || arr.length !== words.length) return null;
    return arr.map((x) => x?.text ?? "");
  } catch (e) { return null; }
}

async function googleCloudBatch(words, lang, opts) {
  const res = await httpRequest({
    hostname: "translation.googleapis.com",
    path: `/language/translate/v2?key=${encodeURIComponent(opts.apiKey)}`,
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ q: words, target: lang, format: "text" }),
  });
  if (!res || res.status !== 200) return null;
  try {
    const data = JSON.parse(res.body);
    const arr = data?.data?.translations;
    if (!Array.isArray(arr) || arr.length !== words.length) return null;
    return arr.map((x) => x?.translatedText ?? "");
  } catch (e) { return null; }
}

const BATCH_FNS = {
  google: googleFreeBatch,
  microsoft: microsoftBatch,
  deepl: deeplBatch,
  "google-cloud": googleCloudBatch,
};

const BATCH_SIZE = 40;

async function batchTranslate(provider, words, lang, opts) {
  const fn = BATCH_FNS[provider];
  if (!fn) return null;
  const out = [];
  for (let i = 0; i < words.length; i += BATCH_SIZE) {
    const chunk = words.slice(i, i + BATCH_SIZE);
    const res = await fn(chunk, lang, opts);
    if (!res || res.length !== chunk.length) {
      // Batch lỗi -> fallback từng từ cho chunk này
      const singles = await Promise.all(chunk.map((w) => PROVIDERS[provider].fn(w, lang, opts)));
      out.push(...singles);
    } else {
      out.push(...res);
    }
  }
  return out;
}

// Dịch danh sách từ: override/cache trước, phần còn lại gọi batch.
// Trả về mảng { word, meanings, source } theo đúng thứ tự input.
async function translateWords(lang, words, opts = {}) {
  const provider = resolveProvider(opts);
  const cacheKey = `${provider}:${lang}`;
  const cache = loadFileCache(cacheKey);
  const out = new Array(words.length);
  const misses = [];

  words.forEach((w, idx) => {
    const word = String(w || "").toLowerCase();
    if (!word) { out[idx] = { word, meanings: [], source: "none" }; return; }

    const override = dict.lookup(lang, word);
    if (override && override.length) {
      out[idx] = { word, meanings: override, source: "override" };
      return;
    }
    if (cache.has(word)) {
      const meanings = cache.get(word);
      out[idx] = { word, meanings, source: meanings.length ? provider : "none" };
      return;
    }
    misses.push({ idx, word });
  });

  if (misses.length) {
    const texts = await batchTranslate(provider, misses.map((m) => m.word), lang, opts);
    misses.forEach((m, j) => {
      const text = texts && texts[j] ? String(texts[j]).trim() : "";
      const ok = text && text.toLowerCase() !== m.word;
      const meanings = ok ? [text] : [];
      cache.set(m.word, meanings);
      out[m.idx] = { word: m.word, meanings, source: ok ? provider : "none" };
    });
    schedulePersist(cacheKey);
  }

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

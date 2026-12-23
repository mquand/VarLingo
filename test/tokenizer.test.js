"use strict";
const assert = require("assert");
const { parseIdentifier, splitSegment, wordAt } = require("../lib/tokenizer");

// splitSegment
assert.deepStrictEqual(splitSegment("render_order_item"), ["render", "order", "item"]);
assert.deepStrictEqual(splitSegment("foo-bar"), ["foo", "bar"]); // kebab-case
assert.deepStrictEqual(splitSegment("data-test-id"), ["data", "test", "id"]);
assert.deepStrictEqual(splitSegment("shopTransaction"), ["shop", "transaction"]);
assert.deepStrictEqual(splitSegment("fbId"), ["fb", "id"]);
assert.deepStrictEqual(splitSegment("HTMLParser"), ["html", "parser"]);
assert.deepStrictEqual(splitSegment("getHTTPResponseCode"), ["get", "http", "response", "code"]);

// parseIdentifier - dot path
const p = parseIdentifier("shop_transaction.creator.name");
assert.deepStrictEqual(p.path, ["shop_transaction", "creator", "name"]);
assert.deepStrictEqual(p.words, ["shop", "transaction", "creator", "name"]);
assert.strictEqual(p.segments.length, 3);
assert.deepStrictEqual(p.segments[1].words, ["creator"]);

// wordAt
const line = "items: (if shop_transaction.shop_transactions_order.order.items, do: x)";
const found = wordAt(line, line.indexOf("creator") >= 0 ? line.indexOf("creator") : 20);
assert.ok(found);
assert.strictEqual(found.raw, "shop_transaction.shop_transactions_order.order.items");

const kebab = wordAt("const dataTestId = el.dataset.foo-bar;", 30);
assert.strictEqual(kebab.raw, "el.dataset.foo-bar"); // cả dot-path, kebab vẫn gộp đúng
const kebab2 = wordAt("x = foo-bar;", 6);
assert.strictEqual(kebab2.raw, "foo-bar");

const camel = wordAt("const renderOrderItem = foo;", 10);
assert.strictEqual(camel.raw, "renderOrderItem");

// edge: không có identifier
assert.strictEqual(wordAt("   ", 1), null);
assert.strictEqual(wordAt("foo + bar", 4), null); // dấu cách hai bên -> '+'? kiểm tra

// translate smoke: override là offline (bắt buộc pass);
// API call là network-dependent -> chỉ warn, không fail CI
// (IP datacenter của GitHub Actions hay bị Google chặn).
const tr = require("../lib/translate");
(async () => {
  const w = await tr.translateWord("vi", "render");
  assert.strictEqual(w.source, "override");
  assert.ok(w.meanings.length > 0);
  console.log("word smoke:", JSON.stringify(w));

  try {
    const r = await tr.translateText("vi", "hello world");
    if (r.translation) console.log("text smoke:", JSON.stringify(r));
    else console.warn("text smoke: API không trả kết quả (có thể bị rate-limit) — bỏ qua");
  } catch (e) {
    console.warn("text smoke: network error —", e.message);
  }
})();

// parseIdentifier edge cases
assert.deepStrictEqual(parseIdentifier("@foo_bar?").words, ["foo", "bar"]);
assert.deepStrictEqual(parseIdentifier("a.b.c").segments.map(s => s.raw), ["a", "b", "c"]);

console.log("All tokenizer tests passed ✓");

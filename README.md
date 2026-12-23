# VarLingo

VS Code extension that translates variable, function, and column names in your code into another language — right on hover.

Supports `snake_case`, `camelCase`, `PascalCase`, `kebab-case`, acronyms (`fb_id` → `fb`, `id`), and dot-paths.

**Translate a selection** — highlight any text/comment and run the command (or `Ctrl+Shift+T`) to translate the whole phrase, not just single words.

## Install

```bash
code --install-extension varlingo-0.1.0.vsix
```

or open this folder in your editor and press `F5` for a dev build.

Tiếng Việt: xem file `README.vn.md`

## Usage

**Hover** — mouse over any identifier to see each word's meaning, aligned in columns:

```
shop_transaction.creator.name → vi

shop_transaction
  shop        → cửa hàng
  transaction → giao dịch
creator       → người tạo
name          → tên
```

**Command** — right-click → "VarLingo: Translate word under cursor" (or `Cmd+Shift+P` → "VarLingo") → detailed panel beside the editor.

**Updates** — the extension checks [GitHub Releases](https://github.com/mquand/VarLingo/releases) automatically ~20s after startup and notifies you when a newer `.vsix` is available. One click downloads and installs it. Manual check: `Cmd+Shift+P` → "VarLingo: Check for Updates".

Works on any identifier-like token: variables, function names, object keys, DB columns, class names — even single words inside string literals.

## Settings

| Setting | Default | Description |
|---|---|---|
| `varlingo.provider` | `google` | `google` (free, no key) · `microsoft` · `deepl` · `google-cloud` |
| `varlingo.apiKey` | _(empty)_ | API key for paid providers. Empty = fallback to free Google |
| `varlingo.region` | _(empty)_ | Microsoft Translator region (e.g. `southeastasia`) |
| `varlingo.targetLanguage` | `vi` | Target language: `vi`, `en`, `ja`... |
| `varlingo.hoverEnabled` | `true` | Toggle hover tooltips |
| `varlingo.maxMeanings` | `3` | Max meanings shown per word |
| `varlingo.autoCheckUpdates` | `true` | Auto-check GitHub Releases on startup |
| `varlingo.displayLanguage` | `vi` | UI language for messages/panels: `vi` or `en` (independent of `targetLanguage`) |
| `varlingo.colorWord` | _(theme blue)_ | Variable-name color in hover/panel, hex e.g. `#3794ff` |
| `varlingo.colorMeaning` | _(theme orange)_ | Translation color in hover/panel, hex e.g. `#ce9178` |

**Status bar** — shows the target language (`vi`) at the bottom-right; click it to pick a new one quickly. Shortcut: `Ctrl+Shift+T` translates the word under cursor / selection.

**Overrides** — `overrides/<lang>.json` is checked before any API. Seed it with words where machine translation picks the wrong sense (e.g. `order` → "đơn hàng" not "đặt hàng"). Edit and it takes effect on next hover.

Get a key: Microsoft Translator (Azure, ~2M chars/month free), DeepL (~500k chars/month free), Google Cloud Translation (~500k chars/month free).

## Cache

Translations are cached in `$TMPDIR/varlingo-cache/<provider>:<lang>.json` — already-translated words never hit the API again. Delete that folder to reset.

## Limitations

- Requires network. The `google` provider is an unofficial endpoint and may be rate-limited occasionally.
- Machine translation sometimes picks a different sense (e.g. `order` → "đặt hàng" instead of "đơn hàng") — use `microsoft`/`deepl` with your own key for better quality.

## Development

```bash
npm test                    # tokenizer tests + translation smoke test
npm run package             # build .vsix
```

```
extension.js          # hover provider, command, webview panel
lib/tokenizer.js       # identifier -> words
lib/translate.js       # providers + cache
```

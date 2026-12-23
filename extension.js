"use strict";

const vscode = require("vscode");
const { parseIdentifier, wordAt } = require("./lib/tokenizer");
const tr = require("./lib/translate");
const updater = require("./lib/updater");

const SOURCE_LABEL = {
  google: "Google (free)",
  microsoft: "Microsoft",
  deepl: "DeepL",
  "google-cloud": "Google Cloud",
  none: "?",
};

function getConfig() {
  return vscode.workspace.getConfiguration("varlingo");
}

function lang() {
  return getConfig().get("targetLanguage", "vi");
}

function translateOpts() {
  const c = getConfig();
  return {
    provider: c.get("provider", "google"),
    apiKey: c.get("apiKey", ""),
    region: c.get("region", ""),
  };
}

function maxMeanings() {
  return getConfig().get("maxMeanings", 3);
}

// Dịch toàn bộ từ trong identifier (dedupe để không gọi Google nhiều lần)
async function analyze(raw) {
  const parsed = parseIdentifier(raw);
  const unique = [...new Set(parsed.words)];
  const results = await tr.translateWords(lang(), unique, translateOpts());
  const byWord = new Map(results.map((r) => [r.word, r]));

  const decorate = (w) => byWord.get(w) || { word: w, meanings: [], source: "none" };

  return {
    raw: parsed.raw,
    segments: parsed.segments.map((seg) => ({
      raw: seg.raw,
      words: seg.words.map((w) => decorate(w)),
    })),
  };
}

function meaningText(w, max) {
  if (!w.meanings || w.meanings.length === 0) return "_(chưa dịch được)_";
  return w.meanings.slice(0, max).join("; ");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function renderPanelHtml(info) {
  const max = maxMeanings();
  const segHtml = info.segments.map((seg) => {
    const wordRows = seg.words.length
      ? seg.words
          .map((w) => {
            const known = w.meanings.length > 0;
            const badge = `<span class="badge ${known ? "ok" : "no"}" title="${SOURCE_LABEL[w.source] || ""}">${known ? "✓" : "?"}</span>`;
            return `<tr><td class="word">${escapeHtml(w.word)} ${badge}</td><td>${escapeHtml(meaningText(w, max))}</td></tr>`;
          })
          .join("")
      : `<tr><td class="word">${escapeHtml(seg.raw)}</td><td><em>ký tự đặc biệt, không tách được</em></td></tr>`;
    return `<div class="seg"><div class="seg-raw">${escapeHtml(seg.raw)}</div><table>${wordRows}</table></div>`;
  }).join('<div class="arrow">→</div>');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 16px; }
    h2 { margin: 0 0 12px; font-size: 15px; }
    .seg { border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 10px 12px; }
    .seg-raw { font-family: var(--vscode-editor-font-family); font-weight: 600; margin-bottom: 6px; }
    table { border-collapse: collapse; width: 100%; }
    td { padding: 3px 8px; vertical-align: top; font-size: 13px; }
    td.word { font-family: var(--vscode-editor-font-family); white-space: nowrap; }
    .arrow { text-align: center; color: var(--vscode-descriptionForeground); padding: 4px 0; }
    .badge { font-size: 11px; }
    .badge.ok { color: #4ec9b0; } .badge.no { color: #ce9178; }
    .hint { color: var(--vscode-descriptionForeground); font-size: 12px; margin-top: 12px; }
  </style></head><body>
    <h2>🔤 <code>${escapeHtml(info.raw)}</code> <span style="font-weight:400;color:var(--vscode-descriptionForeground)">→ ${escapeHtml(lang())}</span></h2>
    ${segHtml}
    <div class="hint">✓ = Google dịch được &middot; ? = không dịch được (offline hoặc từ quá hiếm)</div>
  </body></html>`;
}

function markdownFor(info) {
  const max = maxMeanings();

  // Gom tất cả từ để tính độ rộng cột căn đều
  const allWords = [];
  for (const seg of info.segments) {
    for (const w of seg.words) allWords.push(w.word);
    if (seg.words.length === 0) allWords.push(seg.raw);
  }
  const width = Math.max(...allWords.map((w) => w.length), 3);

  const meaning = (w) =>
    w.meanings.length
      ? w.meanings.slice(0, max).join("; ").replace(/`/g, "'")
      : "(chưa dịch)";

  const lines = [];
  for (const seg of info.segments) {
    if (seg.words.length === 0) {
      lines.push(`${seg.raw.padEnd(width)} → ${meaning({ meanings: [] })}`);
      continue;
    }
    if (seg.words.length > 1) lines.push(seg.raw); // segment gộp: in tên segment làm header
    for (const w of seg.words) {
      const indent = seg.words.length > 1 ? "  " : "";
      lines.push(`${indent}${w.word.padEnd(width)} → ${meaning(w)}`);
    }
  }

  const md = new vscode.MarkdownString(
    `**\`${info.raw}\`** → _${lang()}_\n\n\`\`\`\n${lines.join("\n")}\n\`\`\``,
    true
  );
  md.isTrusted = true;
  return md;
}

function activate(context) {
  if (getConfig().get("hoverEnabled", true)) {
    context.subscriptions.push(
      vscode.languages.registerHoverProvider({ pattern: "**" }, {
        async provideHover(document, position) {
          const line = document.lineAt(position.line).text;
          const found = wordAt(line, position.character);
          if (!found) return null;

          const info = await analyze(found.raw);
          if (!info.segments.some((s) => s.words.length)) return null;
          return new vscode.Hover(markdownFor(info));
        },
      })
    );
  }

  const cmd = vscode.commands.registerCommand("varlingo.translateWord", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const pos = editor.selection.active;
    const line = editor.document.lineAt(pos.line).text;
    const found = wordAt(line, pos.character);

    const raw = found ? found.raw : (editor.document.getText(editor.selection) || "").trim();
    if (!raw) {
      vscode.window.showInformationMessage("Không tìm thấy tên biến tại vị trí con trỏ.");
      return;
    }

    const info = await analyze(raw);
    const panel = vscode.window.createWebviewPanel(
      "varlingo",
      `Dịch: ${raw}`,
      vscode.ViewColumn.Beside,
      { enableScripts: false }
    );
    panel.webview.html = renderPanelHtml(info);
  });
  context.subscriptions.push(cmd);

  // Check update thủ công + tự check 1 lần sau khi khởi động
  context.subscriptions.push(
    vscode.commands.registerCommand("varlingo.checkForUpdates", () => updater.checkForUpdates(context, true))
  );

  if (getConfig().get("autoCheckUpdates", true)) {
    const timer = setTimeout(() => updater.checkForUpdates(context, false), 20000);
    context.subscriptions.push({ dispose: () => clearTimeout(timer) });
  }
}

function deactivate() {}

module.exports = { activate, deactivate };

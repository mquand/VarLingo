"use strict";

const vscode = require("vscode");
const { parseIdentifier, wordAt } = require("./lib/tokenizer");
const tr = require("./lib/translate");
const updater = require("./lib/updater");
const { t } = require("./lib/i18n");

const SOURCE_LABEL = {
  override: "override",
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

function isPaused(context) {
  return context.globalState.get("paused", false) || !getConfig().get("hoverEnabled", true);
}

function color(key, fallbackVar) {
  const v = getConfig().get(key, "").trim();
  return v || fallbackVar;
}

// Dịch toàn bộ từ trong identifier (dedupe để không gọi API nhiều lần)
async function analyze(raw) {
  const parsed = parseIdentifier(raw);
  const unique = [...new Set(parsed.words)];
  const results = await tr.translateWords(lang(), unique, translateOpts());
  const byWord = new Map(results.map((r) => [r.word, r]));

  const decorate = (w) => byWord.get(w) || { word: w, meanings: [], source: "none" };

  // Dedupe: mỗi từ chỉ hiện 1 lần (lần xuất hiện đầu tiên), list phẳng.
  const seen = new Set();
  const words = [];
  for (const seg of parsed.segments) {
    for (const w of seg.words) {
      if (!seen.has(w)) {
        seen.add(w);
        words.push(decorate(w));
      }
    }
  }

  return { raw: parsed.raw, words };
}

function meaningText(w, max) {
  if (!w.meanings || w.meanings.length === 0) return `_(${t("hoverUnknown")})_`;
  return w.meanings.slice(0, max).join("; ");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

const PANEL_CSS = `
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 16px; }
  h2 { margin: 0 0 12px; font-size: 15px; }
  .seg { border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 10px 12px; }
  .seg-raw { font-family: var(--vscode-editor-font-family); font-weight: 600; margin-bottom: 6px; }
  table { border-collapse: collapse; width: 100%; }
  td { padding: 3px 8px; vertical-align: top; font-size: 13px; }
  td.word { font-family: var(--vscode-editor-font-family); white-space: nowrap; color: __WORD_COLOR__; }
  td.mean { color: __MEAN_COLOR__; }
  td.mean-unknown { color: __MEAN_COLOR__; font-style: italic; opacity: .75; }
  .arrow { text-align: center; color: var(--vscode-descriptionForeground); padding: 4px 0; }
  .badge { font-size: 11px; }
  .badge.ok { color: #4ec9b0; } .badge.no { color: __MEAN_COLOR__; }
  .hint { color: var(--vscode-descriptionForeground); font-size: 12px; margin-top: 12px; }
  .lbl { color: var(--vscode-descriptionForeground); font-size: 12px; text-transform: uppercase; letter-spacing: .04em; margin: 10px 0 4px; }
  .text { font-family: var(--vscode-editor-font-family); font-size: 13px; white-space: pre-wrap; background: var(--vscode-textCodeBlock-background); padding: 10px; border-radius: 6px; }
`;

function panelCss() {
  return PANEL_CSS
    .replaceAll("__WORD_COLOR__", color("colorWord", "--vscode-charts-blue, #3794ff"))
    .replaceAll("__MEAN_COLOR__", color("colorMeaning", "--vscode-charts-orange, #ce9178"));
}

function page(title, bodyHtml) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${panelCss()}</style></head><body>${bodyHtml}</body></html>`;
}

function renderPanelHtml(info) {
  const max = maxMeanings();
  const rows = info.words.length
    ? info.words
        .map((w) => {
          const known = w.meanings.length > 0;
          const badge = `<span class="badge ${known ? "ok" : "no"}" title="${SOURCE_LABEL[w.source] || ""}">${known ? "✓" : "?"}</span>`;
          return `<tr><td class="word">${escapeHtml(w.word)} ${badge}</td><td class="${known ? "mean" : "mean-unknown"}">${escapeHtml(meaningText(w, max))}</td></tr>`;
        })
        .join("")
    : `<tr><td class="word">${escapeHtml(info.raw)}</td><td><em>${escapeHtml(t("hoverUnknown"))}</em></td></tr>`;

  return page(
    "word",
    `<h2>🔤 <code>${escapeHtml(info.raw)}</code> <span style="font-weight:400;color:var(--vscode-descriptionForeground)">→ ${escapeHtml(lang())}</span></h2>
    <div class="seg"><table>${rows}</table></div>
    <div class="hint">${t("panelHint")}</div>`
  );
}

function renderTextPanelHtml(result) {
  const translation = result.translation || t("notTranslated");
  return page(
    "text",
    `<h2>🔤 ${escapeHtml(t("textPanelTitle"))} <span style="font-weight:400;color:var(--vscode-descriptionForeground)">→ ${escapeHtml(lang())}</span></h2>
    <div class="lbl">${escapeHtml(t("originalLabel"))}</div>
    <div class="text">${escapeHtml(result.text)}</div>
    <div class="lbl">${escapeHtml(t("translationLabel"))} <span class="badge ${result.translation ? "ok" : "no"}">${SOURCE_LABEL[result.source] || "?"}</span></div>
    <div class="text">${escapeHtml(translation)}</div>`
  );
}

function markdownFor(info) {
  const max = maxMeanings();
  const width = Math.max(...info.words.map((w) => w.word.length), 3);

  const rich = getConfig().get("hoverStyle", "rich") !== "plain";
  if (!rich) {
    // Plain: code block căn cột, không màu (tương thích mọi renderer)
    const lines = info.words.map((w) => {
      const meaning = w.meanings.length
        ? w.meanings.slice(0, max).join("; ").replace(/`/g, "'")
        : t("hoverUnknown");
      return `  ${w.word.padEnd(width)} : ${meaning}`;
    });
    if (lines.length === 0) lines.push(`  ${info.raw.padEnd(width)} : ${t("hoverUnknown")}`);
    const md = new vscode.MarkdownString(
      `**\`${info.raw}\`** → _${lang()}_\n\n\`\`\`\n${lines.join("\n")}\n\`\`\``,
      true
    );
    return md;
  }

  // Lưu ý: sanitizer của VSCode chỉ giữ style trên <span> và chỉ chấp nhận
  // color:#hex; hoặc color:var(--vscode-xxx); — BẮT BUỘC có dấu ; cuối, KHÔNG fallback.
  const C_WORD = color("colorWord", "var(--vscode-charts-blue)");
  const C_MEAN = color("colorMeaning", "var(--vscode-charts-orange)");
  const C_UNKNOWN = color("colorMeaning", "var(--vscode-charts-orange)");
  const C_DIM = "var(--vscode-descriptionForeground)";

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  
  // Normalize: chữ đầu lowercase nếu toàn bộ từ là UPPERCASE (ĐẾN → đến)
  const normalizeMeaning = (text) => {
    return text.split("; ").map((part) => {
      const trimmed = part.trim();
      // Nếu toàn bộ chữ in hoa và > 1 ký tự thì lowercase chữ đầu
      if (trimmed.length > 1 && trimmed === trimmed.toUpperCase() && /[A-ZÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴĐ]/.test(trimmed)) {
        return trimmed.charAt(0).toLowerCase() + trimmed.slice(1).toLowerCase();
      }
      return trimmed;
    }).join("; ");
  };

  const lines = info.words.map((w) => {
    const meaning = w.meanings.length
      ? normalizeMeaning(w.meanings.slice(0, max).join("; ").replace(/`/g, "'"))
      : t("hoverUnknown");
    const mColor = w.meanings.length ? C_MEAN : C_UNKNOWN;
    // Khoảng cách đều: biến + 1 space + : + 1 space + dịch
    return `<tr><td><span style="color:${C_WORD};">${esc(w.word)}</span></td><td>&nbsp;</td><td><span style="color:${C_DIM};">:</span></td><td>&nbsp;</td><td><span style="color:${mColor};">${esc(meaning)}</span></td></tr>`;
  });
  if (lines.length === 0) {
    lines.push(`<tr><td><span style="color:${C_WORD};">${esc(info.raw)}</span></td><td>&nbsp;</td><td><span style="color:${C_DIM};">:</span></td><td>&nbsp;</td><td><span style="color:${C_UNKNOWN};">${esc(t("hoverUnknown"))}</span></td></tr>`);
  }

  const md = new vscode.MarkdownString(
    `**\`${info.raw}\`** → _${lang()}_\n\n<table><tbody>${lines.join("")}</tbody></table>`,
    true
  );
  md.isTrusted = true;
  md.supportHtml = true;
  return md;
}

function showPanel(title, html) {
  const panel = vscode.window.createWebviewPanel("varlingo", title, vscode.ViewColumn.Beside, { enableScripts: false });
  panel.webview.html = html;
}

function activate(context) {
  context.subscriptions.push(
    vscode.languages.registerHoverProvider({ pattern: "**" }, {
      async provideHover(document, position) {
        if (isPaused(context)) return null;
        const line = document.lineAt(position.line).text;
        const found = wordAt(line, position.character);
        if (!found) return null;

        const info = await analyze(found.raw);
        if (!info.words.length) return null;
        return new vscode.Hover(markdownFor(info));
      },
    })
  );

  // Command dịch: ưu tiên selection (dịch cả cụm), không có thì dịch từ dưới con trỏ
  const cmd = vscode.commands.registerCommand("varlingo.translateWord", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    if (isPaused(context)) {
      vscode.window.showInformationMessage(t("pausedMsg"));
      return;
    }

    const selected = editor.document.getText(editor.selection).trim();
    if (selected) {
      const result = await tr.translateText(lang(), selected, translateOpts());
      showPanel(`${t("textPanelTitle")}: ${lang()}`, renderTextPanelHtml(result));
      return;
    }

    const pos = editor.selection.active;
    const line = editor.document.lineAt(pos.line).text;
    const found = wordAt(line, pos.character);
    const raw = found ? found.raw : "";
    if (!raw) {
      vscode.window.showInformationMessage(t("noIdentifier"));
      return;
    }

    const info = await analyze(raw);
    showPanel(`${t("panelTitlePrefix")}: ${raw}`, renderPanelHtml(info));
  });
  context.subscriptions.push(cmd);

  // Status bar: click mở menu (đổi ngôn ngữ / tạm dừng / check update)
  const sb = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  const updateSb = () => {
    const paused = isPaused(context);
    sb.text = paused ? `$(debug-pause) ${lang()}` : `$(globe) ${lang()}`;
    sb.tooltip = paused ? t("sbPausedTooltip") : t("sbTooltip", lang());
  };
  sb.command = "varlingo.statusMenu";
  updateSb();
  sb.show();
  context.subscriptions.push(sb);

  const pick = vscode.commands.registerCommand("varlingo.pickLanguage", async () => {
    const langs = ["vi", "en", "ja", "ko", "zh-CN", "fr", "de", "es", "pt", "ru", "th", "id"];
    const pickLang = await vscode.window.showQuickPick(langs, {
      placeHolder: t("pickTitle"),
      ignoreFocusOut: true,
    });
    if (pickLang) {
      await getConfig().update("targetLanguage", pickLang, true);
    }
  });
  context.subscriptions.push(pick);

  const togglePause = async () => {
    const paused = !context.globalState.get("paused", false);
    await context.globalState.update("paused", paused);
    updateSb();
    vscode.window.showInformationMessage(paused ? t("pausedMsg") : t("resumedMsg"));
  };
  context.subscriptions.push(
    vscode.commands.registerCommand("varlingo.togglePause", togglePause)
  );

  const statusMenu = vscode.commands.registerCommand("varlingo.statusMenu", async () => {
    const paused = isPaused(context);
    const items = [
      { id: "lang", label: `$(globe) ${t("menuPickLang")}`, description: lang() },
      { id: "toggle", label: paused ? `$(play) ${t("menuResume")}` : `$(debug-pause) ${t("menuPause")}` },
      { id: "update", label: `$(cloud-download) ${t("menuCheckUpdates")}` },
    ];
    const sel = await vscode.window.showQuickPick(items, {
      placeHolder: t("menuTitle"),
      ignoreFocusOut: true,
    });
    if (!sel) return;
    if (sel.id === "lang") vscode.commands.executeCommand("varlingo.pickLanguage");
    else if (sel.id === "toggle") togglePause();
    else if (sel.id === "update") vscode.commands.executeCommand("varlingo.checkForUpdates");
  });
  context.subscriptions.push(statusMenu);

  // Refresh status bar + i18n khi đổi setting (kể cả hoverEnabled)
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("varlingo")) updateSb();
    })
  );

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

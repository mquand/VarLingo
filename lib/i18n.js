"use strict";

const vscode = require("vscode");

// i18n cho UI extension (message, panel, updater...).
// Ngôn ngữ hiển thị chọn qua setting varlingo.displayLanguage: "vi" | "en".
// Ngôn ngữ ĐÍCH dịch là varlingo.targetLanguage — 2 cái độc lập nhau.

const STR = {
  vi: {
    hoverUnknown: "(chưa dịch)",
    panelHint: "✓ = đã dịch &middot; ? = không dịch được (offline hoặc từ quá hiếm)",
    noIdentifier: "Không tìm thấy tên biến tại vị trí con trỏ.",
    panelTitlePrefix: "Dịch",
    textPanelTitle: "Dịch đoạn chọn",
    originalLabel: "Nguyên văn",
    translationLabel: "Bản dịch",
    notTranslated: "(không dịch được)",
    repeatedNote: "(đã liệt kê ở trên)",
    sbTooltip: "Ngôn ngữ đích: %s — click để mở menu",
    sbPausedTooltip: "VarLingo đang tạm dừng — click để bật lại",
    pickTitle: "Chọn ngôn ngữ đích",
    menuTitle: "VarLingo",
    menuPickLang: "Đổi ngôn ngữ đích",
    menuPause: "Tạm dừng dịch",
    menuResume: "Bật lại dịch",
    menuCheckUpdates: "Check for Updates",
    pausedMsg: "VarLingo đang tạm dừng. Bật lại qua status bar (góc dưới phải) hoặc menu VarLingo.",
    resumedMsg: "VarLingo đã bật lại.",
    // updater
    upNoRelease: "Không tìm thấy thông tin bản phát hành trên GitHub.",
    upLatest: "Bạn đang dùng phiên bản mới nhất (v%s).",
    upNoVsix: "Đã có bản mới v%s trên GitHub nhưng chưa có file .vsix đính kèm.",
    upViewGithub: "Xem GitHub",
    upAvailable: "Có bản cập nhật mới v%s cho VarLingo! (Hiện tại: v%s)",
    upUpdateNow: "Cập nhật ngay",
    upSeeDetails: "Xem chi tiết",
    upLater: "Để sau",
    upUpdating: "Đang cập nhật VarLingo lên v%s...",
    upDownloading: "Đang tải file cài đặt từ GitHub...",
    upInstalling: "Đang cài đặt...",
    upDone: "Hoàn tất cài đặt!",
    upReloadPrompt: "Đã cập nhật lên v%s! Tải lại cửa sổ để áp dụng.",
    upRestartNow: "Khởi động lại ngay",
    upFailDns: "Không kết nối được tới GitHub (lỗi DNS/mạng). Kiểm tra kết nối rồi thử lại.",
    upFail: "Kiểm tra cập nhật thất bại: %s",
  },
  en: {
    hoverUnknown: "(not translated)",
    panelHint: "✓ = translated &middot; ? = could not translate (offline or too rare)",
    noIdentifier: "No identifier found at the cursor position.",
    panelTitlePrefix: "Translate",
    textPanelTitle: "Translate selection",
    originalLabel: "Original",
    translationLabel: "Translation",
    notTranslated: "(could not translate)",
    repeatedNote: "(listed above)",
    sbTooltip: "Target language: %s — click to open menu",
    sbPausedTooltip: "VarLingo is paused — click to resume",
    pickTitle: "Pick target language",
    menuTitle: "VarLingo",
    menuPickLang: "Change target language",
    menuPause: "Pause translation",
    menuResume: "Resume translation",
    menuCheckUpdates: "Check for Updates",
    pausedMsg: "VarLingo is paused. Resume via the status bar (bottom right) or the VarLingo menu.",
    resumedMsg: "VarLingo resumed.",
    upNoRelease: "No release info found on GitHub.",
    upLatest: "You are on the latest version (v%s).",
    upNoVsix: "v%s is out on GitHub but has no .vsix asset attached.",
    upViewGithub: "View GitHub",
    upAvailable: "VarLingo v%s is available! (current: v%s)",
    upUpdateNow: "Update now",
    upSeeDetails: "View details",
    upLater: "Later",
    upUpdating: "Updating VarLingo to v%s...",
    upDownloading: "Downloading installer from GitHub...",
    upInstalling: "Installing...",
    upDone: "Install complete!",
    upReloadPrompt: "Updated to v%s! Reload the window to apply.",
    upRestartNow: "Restart now",
    upFailDns: "Cannot reach GitHub (DNS/network error). Check your connection and retry.",
    upFail: "Update check failed: %s",
  },
};

function displayLang() {
  return vscode.workspace.getConfiguration("varlingo").get("displayLanguage", "vi");
}

// t("key") hoặc t("key", arg1, arg2) -> sprintf %s
function t(key, ...args) {
  const lang = STR[displayLang()] ? displayLang() : "vi";
  let s = STR[lang][key] ?? STR.vi[key] ?? key;
  for (const a of args) s = s.replace("%s", String(a));
  return s;
}

module.exports = { t, displayLang };

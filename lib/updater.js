"use strict";

const vscode = require("vscode");
const https = require("https");
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");

// Tự check GitHub Releases mới nhất của repo, so semver với version đang cài,
// tải .vsix về và cài qua lệnh workbench.extensions.installExtension.
// Port từ Antigravity-Session-Issue-Tracker (updater.ts), đổi sang CommonJS.

const GITHUB_REPO = "mquand/VarLingo";
const UA = "VarLingo-VSCode-Extension";

async function checkForUpdates(context, manual = false) {
  const currentVersion = (context.extension && context.extension.packageJSON.version) || "0.0.0";

  try {
    const release = await getLatestRelease();
    if (!release || !release.tag_name) {
      if (manual) vscode.window.showInformationMessage("Không tìm thấy thông tin bản phát hành trên GitHub.");
      return;
    }

    const latestVersion = String(release.tag_name).replace(/^v/, "");
    if (compareSemver(latestVersion, currentVersion) <= 0) {
      if (manual) {
        vscode.window.showInformationMessage(`Bạn đang dùng phiên bản mới nhất (v${currentVersion}).`);
      }
      return;
    }

    const vsixAsset = (release.assets || []).find((a) => a.name && a.name.endsWith(".vsix"));
    if (!vsixAsset) {
      if (manual) {
        vscode.window.showWarningMessage(
          `Đã có bản mới v${latestVersion} trên GitHub nhưng chưa có file .vsix đính kèm.`,
          "Xem GitHub"
        ).then((choice) => {
          if (choice === "Xem GitHub") vscode.env.openExternal(vscode.Uri.parse(release.html_url));
        });
      }
      return;
    }

    const choice = await vscode.window.showInformationMessage(
      `Có bản cập nhật mới v${latestVersion} cho VarLingo! (Hiện tại: v${currentVersion})`,
      "Cập nhật ngay",
      "Xem chi tiết",
      "Để sau"
    );

    if (choice === "Xem chi tiết") {
      vscode.env.openExternal(vscode.Uri.parse(release.html_url));
    } else if (choice === "Cập nhật ngay") {
      await performUpdate(vsixAsset.browser_download_url, vsixAsset.name, latestVersion);
    }
  } catch (err) {
    if (manual) {
      const msg = err && (err.code === "ENOTFOUND" || String(err.message || "").includes("ENOTFOUND"))
        ? "Không kết nối được tới GitHub (lỗi DNS/mạng). Kiểm tra kết nối rồi thử lại."
        : (err && err.message) || String(err);
      vscode.window.showErrorMessage(`Kiểm tra cập nhật thất bại: ${msg}`);
    }
  }
}

async function performUpdate(downloadUrl, fileName, targetVersion) {
  const destPath = path.join(os.tmpdir(), fileName);

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Đang cập nhật VarLingo lên v${targetVersion}...`,
      cancellable: false,
    },
    async (progress) => {
      progress.report({ increment: 0, message: "Đang tải file cài đặt từ GitHub..." });
      await downloadWithRedirects(downloadUrl, destPath);

      progress.report({ increment: 60, message: "Đang cài đặt..." });
      try {
        await vscode.commands.executeCommand("workbench.extensions.installExtension", vscode.Uri.file(destPath));
        progress.report({ increment: 100, message: "Hoàn tất cài đặt!" });

        const reloadChoice = await vscode.window.showInformationMessage(
          `Đã cập nhật lên v${targetVersion}! Tải lại cửa sổ để áp dụng.`,
          "Khởi động lại ngay"
        );
        if (reloadChoice === "Khởi động lại ngay") {
          vscode.commands.executeCommand("workbench.action.reloadWindow");
        }
      } finally {
        try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (e) { /* ignore */ }
      }
    }
  );
}

function getLatestRelease() {
  const reqPath = `/repos/${GITHUB_REPO}/releases/latest`;

  if (typeof globalThis.fetch === "function") {
    return (async () => {
      try {
        const res = await globalThis.fetch(`https://api.github.com${reqPath}`, {
          headers: { "User-Agent": UA, Accept: "application/vnd.github.v3+json" },
        });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`GitHub API trả về status ${res.status}`);
        return await res.json();
      } catch (e) {
        return getLatestReleaseNode();
      }
    })();
  }
  return getLatestReleaseNode();
}

function getLatestReleaseNode() {
  const reqPath = `/repos/${GITHUB_REPO}/releases/latest`;
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.github.com",
        path: reqPath,
        method: "GET",
        family: 4,
        timeout: 10000,
        headers: { "User-Agent": UA, Accept: "application/vnd.github.v3+json" },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          if (res.statusCode === 200) {
            try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
          } else if (res.statusCode === 404) {
            resolve(null);
          } else {
            reject(new Error(`GitHub API trả về status ${res.statusCode}`));
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("Request timeout")));
    req.on("error", reject);
    req.end();
  });
}

function downloadWithRedirects(url, dest, maxRedirects = 5) {
  if (typeof globalThis.fetch === "function") {
    return (async () => {
      try {
        const res = await globalThis.fetch(url, {
          headers: { "User-Agent": UA },
          redirect: "follow",
        });
        if (!res.ok) throw new Error(`Server trả về mã lỗi HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        await fs.promises.writeFile(dest, buf);
        return;
      } catch (e) {
        return downloadWithRedirectsNode(url, dest, maxRedirects);
      }
    })();
  }
  return downloadWithRedirectsNode(url, dest, maxRedirects);
}

function downloadWithRedirectsNode(url, dest, maxRedirects) {
  if (maxRedirects <= 0) return Promise.reject(new Error("Quá nhiều redirect khi tải file."));
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https") ? https : http;
    const req = client.get(
      url,
      { family: 4, timeout: 15000, headers: { "User-Agent": UA } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return downloadWithRedirectsNode(res.headers.location, dest, maxRedirects - 1).then(resolve).catch(reject);
        }
        if (res.statusCode !== 200) {
          return reject(new Error(`Server trả về mã lỗi HTTP ${res.statusCode}`));
        }
        const fileStream = fs.createWriteStream(dest);
        res.pipe(fileStream);
        fileStream.on("finish", () => { fileStream.close(); resolve(); });
        fileStream.on("error", (err) => { fs.unlink(dest, () => {}); reject(err); });
      }
    );
    req.on("timeout", () => req.destroy(new Error("Download timeout")));
    req.on("error", reject);
  });
}

function compareSemver(v1, v2) {
  const p1 = String(v1).split(".").map((n) => parseInt(n, 10) || 0);
  const p2 = String(v2).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
    const n1 = p1[i] || 0;
    const n2 = p2[i] || 0;
    if (n1 > n2) return 1;
    if (n1 < n2) return -1;
  }
  return 0;
}

module.exports = { checkForUpdates, compareSemver };

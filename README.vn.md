# VarLingo

Extension VS Code dịch tên biến, hàm, cột dữ liệu trong code sang ngôn ngữ khác — ngay trên tooltip hover.

Hỗ trợ `snake_case`, `camelCase`, `PascalCase`, acronym (`fb_id` → `fb`, `id`) và dot-path.

English: xem file `README.md`

## Cài đặt

```bash
code --install-extension varlingo-0.1.0.vsix
```

hoặc mở thư mục extension bằng editor → `F5` để chạy bản dev.

## Cách dùng

**Hover** — di chuột lên tên biến, tooltip hiện nghĩa từng từ, căn cột dễ đọc:

```
shop_transaction.creator.name → vi

shop_transaction
  shop        → cửa hàng
  transaction → giao dịch
creator       → người tạo
name          → tên
```

**Command** — chuột phải → "VarLingo: Dịch tên biến/từ dưới con trỏ" (hoặc `Cmd+Shift+P` → "VarLingo") → panel chi tiết bên cạnh.

**Cập nhật** — extension tự check [GitHub Releases](https://github.com/mquand/VarLingo/releases) khoảng 20s sau khi khởi động; có bản `.vsix` mới hơn sẽ hiện thông báo, bấm "Cập nhật ngay" là tải + cài luôn. Check thủ công: `Cmd+Shift+P` → "VarLingo: Check for Updates".

Dịch được mọi token giống identifier: biến, tên hàm, key object, tên cột DB, class name — kể cả từ đơn lẻ trong string literal.

## Settings

| Setting | Mặc định | Ý nghĩa |
|---|---|---|
| `varlingo.provider` | `google` | `google` (free, không cần key) · `microsoft` · `deepl` · `google-cloud` |
| `varlingo.apiKey` | _(trống)_ | Key cho provider trả phí. Trống = fallback về Google free |
| `varlingo.region` | _(trống)_ | Region Microsoft Translator (vd `southeastasia`) |
| `varlingo.targetLanguage` | `vi` | Ngôn ngữ đích: `vi`, `en`, `ja`... |
| `varlingo.hoverEnabled` | `true` | Bật/tắt hover |
| `varlingo.maxMeanings` | `3` | Số nghĩa tối đa mỗi từ |
| `varlingo.autoCheckUpdates` | `true` | Tự check GitHub Releases khi khởi động |

Lấy key: Microsoft Translator (Azure, free ~2M ký tự/tháng), DeepL (free ~500k/tháng), Google Cloud Translation (free ~500k/tháng).

## Cache

Kết quả dịch lưu ở `$TMPDIR/varlingo-cache/<provider>:<lang>.json` — từ đã dịch không gọi lại API. Xóa thư mục đó để reset.

## Giới hạn

- Cần mạng. Provider `google` là endpoint không chính thức, có thể bị chặn tạm thời.
- Dịch máy đôi khi ra nghĩa chưa chuẩn (vd `order` → "đặt hàng" thay vì "đơn hàng") — dùng `microsoft`/`deepl` với key riêng cho chất lượng tốt hơn.

## Phát triển

```bash
npm test                    # test tokenizer + smoke test dịch
npm run package             # build .vsix
```

```
extension.js          # hover provider, command, webview panel
lib/tokenizer.js       # tách identifier -> từ
lib/translate.js       # providers + cache
```

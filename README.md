# Bot Zalo trả lời khách bằng AI (zca-js + Gemini, chạy bằng Docker)

Bot đăng nhập **Zalo cá nhân** của shop bằng mã QR, lắng nghe tin nhắn riêng của khách và trả lời bằng AI Gemini
dựa trên **kiến thức của shop** (file text + file Excel bảng giá). Mỗi khách có một thư mục nhớ riêng, AI đọc được
**ảnh khách gửi** (ví dụ ảnh chuyển khoản) và ghi lại vào bộ nhớ của khách đó.

> zca-js là thư viện **không chính thức**: Zalo có thể khoá tài khoản dùng công cụ tự động. Nên dùng một số Zalo riêng cho shop,
> đừng dùng Zalo cá nhân quan trọng. Mỗi tài khoản Zalo chỉ cho **một** chương trình lắng nghe tin cùng lúc.

## Cần có
- Docker Desktop (Windows/Mac) hoặc Docker trên Linux
- Khoá Gemini miễn phí: https://aistudio.google.com/apikey

## Chạy
```bash
cp .env.example .env          # Windows: copy .env.example .env
# mở .env, dán khoá Gemini vào GEMINI_API_KEY=
docker compose up -d --build
docker logs -f zalo-bot       # chờ dòng "MỞ FILE data/qr.png ..."
```
Mở file `data/qr.png`, dùng app Zalo trên điện thoại quét mã (trong khoảng 1 phút) rồi bấm Đăng nhập.
Phiên đăng nhập lưu ở `data/cred.json` — **giữ bí mật**, lần sau chạy lại không phải quét nữa.

## Kiến thức của shop — thư mục `kien_thuc/`
- Mọi file `.txt` / `.md` (thông tin tiệm, chính sách, cách đặt hàng...) và `.xlsx` (bảng giá) trong thư mục này đều đưa cho AI.
- Sửa file là bot dùng ngay ở tin nhắn sau, không cần khởi động lại.
- AI chỉ trả lời theo kiến thức này; điều gì không có thì hẹn hỏi lại chủ tiệm.

## Bộ nhớ từng khách — `data/khach/<mã khách>/`
| File | Nội dung |
|---|---|
| `tin_gan_day.txt` | các tin gần nhất (khách + shop) |
| `tom_tat.txt` | tóm tắt hội thoại cũ: tên, SĐT, món đã hỏi/đặt, hẹn, tiền đã chuyển, việc còn dở |
| `ghi_nho.txt` | kết quả AI đọc ảnh khách gửi (vd: số tiền, nội dung chuyển khoản) |
| `anh/` | ảnh khách gửi, tải về |
| `luu_tru.txt` | toàn bộ tin, giữ tối đa 30 KB mới nhất |

Ví dụ khách gửi ảnh chuyển khoản: xem [vi_du/](vi_du/README.md).

Khi `tin_gan_day.txt` vượt **10 KB**, AI gộp phần tin cũ vào `tom_tat.txt` (~5 KB) và giữ ~5 KB tin mới nhất:
nửa bộ nhớ đưa cho AI là tóm tắt, nửa còn lại là tin gần nhất. Các con số chỉnh ở đầu `index.js` (`GIOI_HAN`, `NGUONG`).

Bản này lưu bằng **file** cho dễ xem, dễ sửa. Khi nhiều khách, có thể chuyển phần bộ nhớ sang database
(SQLite, PostgreSQL...) mà không phải đổi cách bot trả lời.

## Lệnh hay dùng
```bash
docker logs -f zalo-bot        # xem tin đến / tin trả lời
docker compose restart         # khởi động lại
docker compose down            # dừng bot
```

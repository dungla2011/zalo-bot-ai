# Bot Zalo trả lời khách bằng AI (zca-js + Gemini, chạy bằng Docker)

Bot đăng nhập **Zalo cá nhân** của shop bằng mã QR, lắng nghe tin nhắn riêng của khách và trả lời bằng AI Gemini
dựa trên **kiến thức của shop** (file text + file Excel bảng giá). Mỗi khách có một thư mục nhớ riêng, AI đọc được
**ảnh khách gửi** (ví dụ ảnh chuyển khoản) và ghi lại vào bộ nhớ của khách đó.

> zca-js là thư viện **không chính thức**. Zalo giới hạn số tin gửi đi mỗi phút, nên đừng cho bot gửi tin hàng loạt quá nhanh.
> Nên dùng một số Zalo riêng cho shop. Mỗi tài khoản Zalo chỉ cho **một** chương trình lắng nghe tin cùng lúc.

## Cần có
- Docker Desktop (Windows/Mac) hoặc Docker trên Linux
- Khoá Gemini miễn phí: https://aistudio.google.com/apikey (gói miễn phí giới hạn số lượt gọi; shop nhắn nhiều thì nâng cấp gói trả phí)

## Chạy
```bash
cp .env.example .env          # Windows: copy .env.example .env
# mở .env, dán khoá Gemini vào GEMINI_API_KEY=
docker compose up -d --build
```
Mở trình duyệt vào **http://localhost:3000**: trang hiện mã QR, dùng app Zalo trên điện thoại quét mã
(mã sống khoảng 1 phút, hết hạn tự đổi) rồi bấm Đăng nhập. Không có trình duyệt thì mở file `data/qr.png`.
Phiên đăng nhập lưu ở `data/cred.json` — **giữ bí mật**, lần sau chạy lại không phải quét nữa.

## Trang hộp thư — http://localhost:3000
- Danh sách khách bên trái, hội thoại bên phải: tin khách, tin **AI trả lời**, tin **Chủ tiệm**, ảnh khách gửi. Tin mới hiện ngay.
- Chủ tiệm gõ trả lời ngay trên trang (hoặc nhắn bằng app Zalo trên điện thoại): **AI tự tạm tắt với khách đó**
  để không trả lời chồng lên người thật. Bật lại bằng công tắc "AI tự trả lời".
- Trang chạy chung chương trình với bot vì Zalo chỉ cho **một** chương trình lắng nghe tin mỗi tài khoản.
  Cổng chỉ mở trên máy này (`127.0.0.1:3000` trong `docker-compose.yml`); muốn mở ra mạng thì phải tự thêm đăng nhập.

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
| `tin_nhan.jsonl` | nhật ký chat cho trang hộp thư (ai gửi: khách / AI / chủ tiệm) |
| `khach.json` | tên khách (tên gợi nhớ shop đặt trong Zalo, không có thì tên Zalo của khách), AI đang bật hay tắt |

Ví dụ khách gửi ảnh chuyển khoản: xem [vi_du/](vi_du/README.md).

Khi `tin_gan_day.txt` vượt **10 KB**, AI gộp phần tin cũ vào `tom_tat.txt` (~5 KB) và giữ ~5 KB tin mới nhất:
nửa bộ nhớ đưa cho AI là tóm tắt, nửa còn lại là tin gần nhất. Các con số chỉnh ở đầu `index.js` (`GIOI_HAN`, `NGUONG`).

**Chi phí token:** mỗi lần trả lời AI chỉ nhận kiến thức shop + tóm tắt + tin gần nhất (≤ 10 KB) + ghi nhớ ảnh (≤ 2 KB), không nhận
`luu_tru.txt` (30 KB chỉ là bản lưu trên máy). Khách nhắn lâu đến đâu thì phần bộ nhớ gửi AI cũng không quá ~4–5 nghìn token mỗi tin.
Giảm `NGUONG` nếu muốn rẻ hơn nữa (AI nhớ ít tin gần hơn).

Bản này lưu bằng **file** cho dễ xem, dễ sửa. Khi nhiều khách, có thể chuyển phần bộ nhớ sang database
(SQLite, PostgreSQL...) mà không phải đổi cách bot trả lời. Node 24 có sẵn SQLite (`node:sqlite`), không cần cài thêm.

## Lệnh hay dùng
```bash
docker logs -f zalo-bot        # xem tin đến / tin trả lời
docker compose restart         # khởi động lại
docker compose down            # dừng bot
```

# Ví dụ: khách gửi ảnh chuyển khoản

Ảnh mẫu (`anh_chuyen_khoan_mau.jpg`, ảnh minh hoạ, không phải giao dịch thật) khách gửi kèm lời "em cọc bánh nhé".

![ảnh chuyển khoản mẫu](anh_chuyen_khoan_mau.jpg)

Bot tải ảnh về `data/khach/<mã khách>/anh/`, AI đọc ảnh rồi ghi vào `ghi_nho.txt` của khách:

```
[19:26:32 18/12/2026] Ảnh anh/1797596790493.jpg: - Ngân hàng: ACB (ACB ONE) - Số tiền: 175.000 VND - Thời gian: 19:30 18/12/2026 - Nội dung chuyển khoản: Nguyen coc banh 20cm 0912345678 - Tên người nhận: TIEM BANH HOA MAI - Mã giao dịch: FT26352918274
```

Bot trả lời khách:

> Dạ em đã nhận được ảnh chuyển khoản số tiền 175.000 VND với nội dung "Nguyen coc banh 20cm 0912345678". Em gửi chủ tiệm kiểm tra tài khoản rồi báo lại anh/chị ngay ạ.

Lưu ý: ảnh chuyển khoản có thể bị làm giả — bot chỉ ghi nhận, chủ tiệm vẫn phải kiểm tra tài khoản ngân hàng.

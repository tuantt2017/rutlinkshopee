# Rút Gọn Link Shopee - Hiển Thị Đẹp Trên Facebook & Zalo

Dự án rút gọn link Shopee (và bất kỳ liên kết thương mại điện tử nào), giải quyết triệt để vấn đề:
1. **Dán link rút gọn lên Facebook nhưng vẫn hiển thị đầy đủ Ảnh sản phẩm, Tên sản phẩm, Mô tả** (thông qua cơ chế Open Graph Meta Tags dành riêng cho Facebook Crawler).
2. **Người dùng Facebook click vào link** -> Chuyển hướng tức thì sang link Shopee gốc (hoặc mở App Shopee).
3. **Không cần đăng nhập, không cần cấu hình phức tạp**: Khách chỉ cần dán link -> Bấm rút gọn.
4. **Bảng quản trị đơn giản**: Admin truy cập `/admin` và nhập mật khẩu bí mật (mặc định: `admin123`) để xem toàn bộ danh sách link, số lượt click, và xóa link nếu cần.

---

## Cấu trúc thư mục

```
Face/
├── data/
│   └── links.json          # Bảng lưu trữ duy nhất toàn bộ link đã rút gọn
├── public/
│   ├── index.html          # Giao diện người dùng rút link
│   ├── admin.html          # Bảng quản trị danh sách link (chỉ admin xem được)
│   ├── 404.html            # Trang thông báo khi mã link không tồn tại
│   ├── style.css           # Giao diện hiện đại, tối ưu di động
│   └── app.js              # Logic giao diện (lấy thông tin, tạo link, copy)
├── services/
│   ├── database.js         # Thao tác đọc/ghi/xóa dữ liệu bảng links
│   └── scraper.js          # Tự động lấy Ảnh và Tên sản phẩm từ Shopee
├── server.js               # Máy chủ Express xử lý phân biệt Bot Facebook & Người dùng
├── package.json
└── README.md
```

---

## Cách chạy dự án

### 1. Cài đặt thư viện:
```bash
npm install
```

### 2. Khởi động máy chủ:
```bash
npm start
```
Server sẽ chạy tại địa chỉ: `http://localhost:3000`

- Trang rút gọn link cho khách: `http://localhost:3000`
- Trang xem bảng danh sách link cho Admin: `http://localhost:3000/admin` (Mật khẩu: `admin123`)

---

## Cơ chế hoạt động với Facebook (Bí quyết kỹ thuật)

1. **Khi bạn dán link rút gọn lên Facebook:**
   Facebook gửi một con bot mang User-Agent `facebookexternalhit/1.1` truy cập vào link của bạn.
   File `server.js` phát hiện đây là bot Facebook nên **không chuyển hướng ngay**, mà trả về mã HTML chứa các thẻ:
   ```html
   <meta property="og:title" content="Tên áo thun Shopee..." />
   <meta property="og:image" content="https://down-vn.img.susercontent.com/..." />
   <meta property="og:description" content="Giá ưu đãi, xem ngay trên Shopee" />
   ```
   Nhờ đó, Facebook hiển thị thẻ xem trước (Card Thumbnail) sản phẩm đẹp mắt.

2. **Khi khách hàng bấm vào link:**
   Trình duyệt của khách hàng không phải là bot Facebook, `server.js` lập tức:
   - Tăng số lượt Click lên `+1`.
   - Gửi lệnh `HTTP 302 Redirect` chuyển thẳng khách sang link Shopee gốc.

---

## Cách đưa lên mạng Internet (Triển khai miễn phí)

Bạn có thể đưa toàn bộ mã nguồn này lên các nền tảng chạy Node.js hoàn toàn miễn phí:
1. **Render.com** (Tạo Web Service -> chọn Node.js -> Build command: `npm install` -> Start command: `npm start`).
2. **Railway.app** hoặc **Fly.io**.
3. Khi đưa lên mạng, bạn gắn tên miền ngắn của bạn (ví dụ: `shp.link` hoặc `tenban.shop`) vào Cloudflare để có link rút gọn ngắn và uy tín nhất khi chia sẻ lên Facebook.

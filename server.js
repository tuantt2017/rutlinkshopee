const express = require('express');
const cors = require('cors');
const path = require('path');
const { customAlphabet } = require('nanoid');
const db = require('./services/database');
const scraper = require('./services/scraper');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'admin123';

// Generator sinh mã rút gọn 6 ký tự ngẫu nhiên (chữ và số)
const nanoid = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', 6);

// Tin tưởng proxy (Reverse proxy của Vercel, Render, Cloudflare, Nginx)
app.set('trust proxy', 1);

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Hàm escape HTML để tránh lỗi vỡ thẻ meta
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Kiểm tra xem User-Agent có phải là Bot mạng xã hội không
function isSocialBot(userAgent = '') {
  const bots = [
    'facebookexternalhit',
    'facebot',
    'facebookplatform',
    'twitterbot',
    'telegrambot',
    'whatsapp',
    'linkedinbot',
    'pinterest',
    'slackbot',
    'zalo'
  ];
  const ua = (userAgent || '').toLowerCase();
  return bots.some(bot => ua.includes(bot));
}

// Lấy Base URL chuẩn (Hỗ trợ HTTPS đằng sau Cloudflare/Vercel/Render)
function getBaseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}`;
}

// ================= API ENDPOINTS =================

// 1. API Cào thông tin sản phẩm (Tên, ảnh, mô tả) từ link Shopee
app.post('/api/preview', async (req, res) => {
  try {
    const { url } = req.body;
    if (!url) {
      return res.status(400).json({ error: 'Vui lòng cung cấp link Shopee' });
    }

    const meta = await scraper.extractMetadata(url);
    return res.json(meta);
  } catch (err) {
    console.error('Lỗi API /api/preview:', err);
    return res.status(500).json({
      success: false,
      title: 'Sản phẩm Shopee',
      image: '',
      description: 'Xem chi tiết trên Shopee'
    });
  }
});

// 2. API Tạo link rút gọn (Bọc try-catch tuyệt đối để không bao giờ bị treo)
app.post('/api/shorten', async (req, res) => {
  try {
    let { originalUrl, customCode, title, image, description } = req.body;

    if (!originalUrl) {
      return res.status(400).json({ error: 'Link gốc không được để trống' });
    }

    originalUrl = originalUrl.trim();
    if (!originalUrl.startsWith('http://') && !originalUrl.startsWith('https://')) {
      originalUrl = 'https://' + originalUrl;
    }

    let code = customCode ? customCode.trim() : nanoid();

    if (customCode) {
      const existing = db.findByCode(code);
      if (existing) {
        return res.status(400).json({ error: 'Mã rút gọn này đã có người sử dụng, vui lòng chọn mã khác!' });
      }
    }

    // Nếu chưa có ảnh hoặc tiêu đề (ví dụ bấm nhanh nút rút gọn mà chưa cào trước)
    if (!title || !image) {
      try {
        const meta = await scraper.extractMetadata(originalUrl);
        title = title || meta.title;
        image = image || meta.image;
        description = description || meta.description;
      } catch (e) {
        console.warn('Lỗi cào ngầm trong shorten:', e.message);
      }
    }

    const newLink = db.createLink({
      code,
      originalUrl,
      title: title || 'Sản phẩm trên Shopee',
      image: image || 'https://down-vn.img.susercontent.com/file/vn-11134207-81ztc-msdnt8tog9hm7a@aspect_t2_w1_h1_cffffff',
      description: description || 'Xem ngay trên Shopee với giá ưu đãi'
    });

    const baseUrl = getBaseUrl(req);
    return res.json({
      success: true,
      shortCode: newLink.code,
      shortUrl: `${baseUrl}/${newLink.code}`,
      data: newLink
    });
  } catch (err) {
    console.error('Lỗi nghiêm trọng tại /api/shorten:', err);
    return res.status(500).json({ error: 'Lỗi máy chủ khi tạo link: ' + err.message });
  }
});

// 3. API Công khai: Lấy danh sách sản phẩm Tiếp thị liên kết (Affiliate)
app.get('/api/affiliates', (req, res) => {
  try {
    const items = db.getAllAffiliates();
    return res.json({ success: true, items });
  } catch (err) {
    return res.json({ success: true, items: [] });
  }
});

// 4. API Ghi nhận lượt click sản phẩm Affiliate
app.post('/api/affiliates/:id/click', (req, res) => {
  try {
    const { id } = req.params;
    const item = db.incrementAffiliateClick(id);
    return res.json({ success: !!item });
  } catch (err) {
    return res.json({ success: false });
  }
});

// ================= ADMIN APIS (Cần Secret Key) =================

app.get('/api/admin/links', (req, res) => {
  try {
    const secret = req.query.secret || req.headers['x-admin-secret'];
    if (secret !== ADMIN_SECRET) {
      return res.status(401).json({ error: 'Mật khẩu truy cập Admin không đúng!' });
    }
    const links = db.getAllLinks();
    return res.json({ success: true, links });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/links/:code', (req, res) => {
  try {
    const secret = req.query.secret || req.headers['x-admin-secret'];
    if (secret !== ADMIN_SECRET) {
      return res.status(401).json({ error: 'Không có quyền xóa' });
    }
    const { code } = req.params;
    const deleted = db.deleteLink(code);
    return res.json({ success: deleted });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/affiliates', (req, res) => {
  try {
    const secret = req.query.secret || req.headers['x-admin-secret'];
    if (secret !== ADMIN_SECRET) {
      return res.status(401).json({ error: 'Mật khẩu truy cập Admin không đúng!' });
    }
    const items = db.getAllAffiliates();
    return res.json({ success: true, items });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/affiliates', async (req, res) => {
  try {
    const secret = req.query.secret || req.headers['x-admin-secret'];
    if (secret !== ADMIN_SECRET) {
      return res.status(401).json({ error: 'Không có quyền thao tác' });
    }

    let { affiliateUrl, title, image, price } = req.body;
    if (!affiliateUrl) {
      return res.status(400).json({ error: 'Vui lòng cung cấp link Shopee Affiliate' });
    }

    if (!title || !image) {
      try {
        const meta = await scraper.extractMetadata(affiliateUrl);
        title = title || meta.title;
        image = image || meta.image;
      } catch (e) {}
    }

    const newItem = db.addAffiliateProduct({
      title: title || 'Sản phẩm Shopee',
      price: price || 'Ưu đãi Shopee',
      image: image || '',
      affiliateUrl
    });

    return res.json({ success: true, item: newItem });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/affiliates/:id', (req, res) => {
  try {
    const secret = req.query.secret || req.headers['x-admin-secret'];
    if (secret !== ADMIN_SECRET) {
      return res.status(401).json({ error: 'Không có quyền xóa' });
    }

    const { id } = req.params;
    const deleted = db.deleteAffiliateProduct(id);
    return res.json({ success: deleted });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ================= TRANG QUẢN TRỊ ADMIN (ĐẶT TRƯỚC /:code) =================
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// ================= ROUTE CHUYỂN HƯỚNG /:code (QUAN TRỌNG NHẤT) =================

app.get('/:code', (req, res) => {
  try {
    const { code } = req.params;

    if (code.includes('.') || code === 'admin' || code === 'api') {
      return res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
    }

    const link = db.findByCode(code);
    if (!link) {
      return res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
    }

    const userAgent = req.get('User-Agent') || '';
    const isBot = isSocialBot(userAgent);

    // Nếu là Bot Facebook / Zalo: Trả về HTML chứa thẻ Open Graph
    if (isBot) {
      const baseUrl = getBaseUrl(req);
      const currentFullUrl = `${baseUrl}/${link.code}`;
      const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(link.title)}</title>
  
  <meta property="og:type" content="product" />
  <meta property="og:url" content="${currentFullUrl}" />
  <meta property="og:title" content="${escapeHtml(link.title)}" />
  <meta property="og:description" content="${escapeHtml(link.description)}" />
  <meta property="og:image" content="${escapeHtml(link.image)}" />
  <meta property="og:image:width" content="600" />
  <meta property="og:image:height" content="600" />

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(link.title)}" />
  <meta name="twitter:description" content="${escapeHtml(link.description)}" />
  <meta name="twitter:image" content="${escapeHtml(link.image)}" />
</head>
<body>
  <h1>${escapeHtml(link.title)}</h1>
  <p>${escapeHtml(link.description)}</p>
  <img src="${escapeHtml(link.image)}" alt="Thumbnail" />
  <script>
    window.location.replace("${link.originalUrl}");
  </script>
</body>
</html>`;
      return res.send(html);
    }

    // Nếu là người dùng thật: tăng click và chuyển tiếp 302
    db.incrementClick(link.code);
    return res.redirect(302, link.originalUrl);
  } catch (err) {
    console.error('Lỗi chuyển hướng /:code:', err);
    return res.status(500).send('Đã có lỗi xảy ra');
  }
});

// Khởi chạy server
app.listen(PORT, () => {
  console.log(`Server đang chạy tại cổng: ${PORT}`);
  console.log(`Trang Admin tại: /admin (Mật khẩu: ${ADMIN_SECRET})`);
});

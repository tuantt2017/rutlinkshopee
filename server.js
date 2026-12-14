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
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Đồng bộ dữ liệu từ Cloud KV (nếu có) và đảm bảo các thao tác ghi kịp đẩy lên Cloud trước khi trả response
app.use(async (req, res, next) => {
  if (req.path.includes('.') || req.path === '/admin') {
    return next();
  }
  try {
    const forceSync = req.path.startsWith('/api/admin');
    await db.ensureSynced(forceSync);
  } catch (e) {}

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      db.waitForPendingWrites()
        .catch(() => {})
        .finally(() => originalJson(body));
      return res;
    };
  }
  next();
});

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

// Chuyển đường dẫn ảnh tương đối thành URL tuyệt đối (bắt buộc cho Facebook og:image)
function resolveImageUrl(image, baseUrl) {
  const img = (image || '').trim();
  if (!img) return `${baseUrl}${scraper.DEFAULT_SHOPEE_IMAGE}`;
  if (img.startsWith('/')) return `${baseUrl}${img}`;
  return img;
}

// Middleware xác thực quyền Admin qua secret query hoặc header
function requireAdmin(req, res, next) {
  const secret = req.query.secret || req.headers['x-admin-secret'];
  if (secret !== ADMIN_SECRET) {
    return res.status(401).json({ error: 'Mật khẩu truy cập Admin không đúng!' });
  }
  next();
}

// Sinh mã rút gọn duy nhất theo tiền tố (dùng cho xoay vòng link)
function generateUniqueCode(prefix = '') {
  const cleanPrefix = (prefix || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '');

  for (let i = 0; i < 10; i++) {
    const suffix = nanoid().slice(0, cleanPrefix ? 4 : 6);
    const candidate = cleanPrefix ? `${cleanPrefix}-${suffix}` : suffix;
    if (!db.findByCode(candidate)) {
      return candidate;
    }
  }
  return `${cleanPrefix ? cleanPrefix + '-' : ''}${Date.now().toString(36)}`;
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

    const baseUrl = getBaseUrl(req);
    const newLink = db.createLink({
      code,
      originalUrl,
      title: title || 'Sản phẩm chính hãng trên Shopee',
      image: image || scraper.DEFAULT_SHOPEE_IMAGE,
      description: description || 'Ưu đãi giá tốt, miễn phí vận chuyển. Xem chi tiết ngay trên Shopee!'
    });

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

// 3. API Công khai: Lấy danh sách sản phẩm Tiếp thị liên kết (Affiliate) + Cấu hình Popup Deal
app.get('/api/affiliates', (req, res) => {
  try {
    const items = db.getAllAffiliates();
    const popupSettings = db.getSettings();
    return res.json({ success: true, items, popupSettings });
  } catch (err) {
    return res.json({ success: true, items: [], popupSettings: db.getSettings() });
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
    const rawLinks = db.getAllLinks();
    const todayDate = db.getTodayDateKeyVN();
    const links = rawLinks.map(link => ({
      ...link,
      todayClicks: db.getLinkTodayClicks(link)
    }));
    const totalTodayClicks = links.reduce((sum, l) => sum + (l.todayClicks || 0), 0);
    return res.json({ success: true, todayDate, totalTodayClicks, links });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/links', requireAdmin, (req, res) => {
  try {
    const cleared = db.clearAllLinks();
    return res.json({ success: cleared });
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

// Thêm hàng loạt nhiều sản phẩm Affiliate cùng lúc (mỗi dòng 1 link Shopee, hỗ trợ định dạng "link | giá")
app.post('/api/admin/affiliates/bulk', requireAdmin, async (req, res) => {
  try {
    const { lines } = req.body;
    const rawLines = Array.isArray(lines)
      ? lines
      : String(lines || '')
          .split(/\r?\n/)
          .map(s => s.trim())
          .filter(Boolean);

    if (rawLines.length === 0) {
      return res.status(400).json({ error: 'Vui lòng dán ít nhất 1 link Shopee' });
    }

    const targets = rawLines.slice(0, 20);
    const parsed = targets.map(line => {
      const [urlPart, pricePart] = line.split('|').map(s => s.trim());
      return {
        affiliateUrl: urlPart,
        price: pricePart || 'Ưu đãi Shopee'
      };
    });

    // Cào thông tin song song cho tối đa 20 link
    const extracted = await Promise.all(
      parsed.map(async entry => {
        try {
          const meta = await scraper.extractMetadata(entry.affiliateUrl);
          return {
            affiliateUrl: entry.affiliateUrl,
            price: entry.price,
            title: meta.title || 'Sản phẩm Shopee',
            image: meta.image || ''
          };
        } catch (e) {
          return {
            affiliateUrl: entry.affiliateUrl,
            price: entry.price,
            title: 'Sản phẩm Shopee',
            image: ''
          };
        }
      })
    );

    // Đảo ngược khi unshift để dòng đầu tiên đứng đầu trang chủ
    const addedItems = [];
    for (let i = extracted.length - 1; i >= 0; i--) {
      const item = db.addAffiliateProduct(extracted[i]);
      if (item) addedItems.unshift(item);
    }

    return res.json({ success: true, addedCount: addedItems.length, items: addedItems });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Cập nhật thông tin sản phẩm hoặc ghim lên đầu trang chủ
app.patch('/api/admin/affiliates/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { moveToTop, title, price, image, affiliateUrl } = req.body;

    if (moveToTop) {
      const moved = db.moveAffiliateToTop(id);
      if (!moved) return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
      return res.json({ success: true, item: moved });
    }

    const updated = db.updateAffiliateProduct(id, { title, price, image, affiliateUrl });
    if (!updated) return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    return res.json({ success: true, item: updated });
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

// ================= CÔNG CỤ SEEDING & XOAY VÒNG LINK =================

// Tạo nhiều mã rút gọn xoay vòng trỏ về cùng 1 link Shopee (chống spam URL trên Facebook)
app.post('/api/admin/rotate-links', requireAdmin, async (req, res) => {
  try {
    let { originalUrl, prefix, count, title, image, description } = req.body;
    if (!originalUrl || !originalUrl.trim()) {
      return res.status(400).json({ error: 'Vui lòng nhập link Shopee gốc' });
    }

    originalUrl = originalUrl.trim();
    if (!originalUrl.startsWith('http://') && !originalUrl.startsWith('https://')) {
      originalUrl = 'https://' + originalUrl;
    }

    const total = Math.min(Math.max(parseInt(count, 10) || 3, 1), 10);

    // Chỉ lấy metadata 1 lần duy nhất cho cả loạt link
    if (!title || !image) {
      try {
        const meta = await scraper.extractMetadata(originalUrl);
        title = title || meta.title;
        image = image || meta.image;
        description = description || meta.description;
      } catch (e) {}
    }

    const baseUrl = getBaseUrl(req);
    const createdLinks = [];

    for (let i = 0; i < total; i++) {
      const code = generateUniqueCode(prefix);
      const record = db.createLink({
        code,
        originalUrl,
        title: title || 'Sản phẩm chính hãng trên Shopee',
        image: image || scraper.DEFAULT_SHOPEE_IMAGE,
        description: description || 'Ưu đãi giá tốt, miễn phí vận chuyển. Xem chi tiết ngay trên Shopee!'
      });
      createdLinks.push({
        code: record.code,
        shortUrl: `${baseUrl}/${record.code}`,
        title: record.title,
        image: record.image
      });
    }

    return res.json({ success: true, links: createdLinks });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Lấy toàn bộ dữ liệu Seeding (mẫu câu, lịch sử bài viết, group mục tiêu)
app.get('/api/admin/seeding', requireAdmin, (req, res) => {
  try {
    const data = db.getSeedingData();
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayCount = data.history.filter(
      h => h.status === 'commented' && (h.createdAt || '').startsWith(todayPrefix)
    ).length;
    return res.json({ success: true, ...data, todayCount });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Thêm / xóa mẫu bình luận Spintax
app.post('/api/admin/seeding/templates', requireAdmin, (req, res) => {
  try {
    const { name, content } = req.body;
    if (!content || !content.trim()) {
      return res.status(400).json({ error: 'Nội dung mẫu bình luận không được để trống' });
    }
    const item = db.addSeedingTemplate({ name, content });
    return res.json({ success: true, item });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/seeding/templates/:id', requireAdmin, (req, res) => {
  try {
    const deleted = db.deleteSeedingTemplate(req.params.id);
    return res.json({ success: deleted });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Lưu / cập nhật / xóa lịch sử bài viết đã comment (chống comment trùng)
app.post('/api/admin/seeding/history', requireAdmin, (req, res) => {
  try {
    const { postUrl, note, keyword, shortCode, shortUrl, commentText, status } = req.body;
    if (!postUrl || !postUrl.trim()) {
      return res.status(400).json({ error: 'Vui lòng dán link bài viết Facebook' });
    }
    const result = db.addSeedingHistory({
      postUrl,
      note,
      keyword,
      shortCode,
      shortUrl,
      commentText,
      status
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/seeding/history/:id', requireAdmin, (req, res) => {
  try {
    const { status } = req.body;
    const item = db.updateSeedingHistoryStatus(req.params.id, status);
    if (!item) return res.status(404).json({ error: 'Không tìm thấy lịch sử' });
    return res.json({ success: true, item });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/seeding/history/:id', requireAdmin, (req, res) => {
  try {
    const deleted = db.deleteSeedingHistory(req.params.id);
    return res.json({ success: deleted });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Thêm / xóa Group Facebook mục tiêu
app.post('/api/admin/seeding/groups', requireAdmin, (req, res) => {
  try {
    const { name, groupUrl } = req.body;
    if (!groupUrl || !groupUrl.trim()) {
      return res.status(400).json({ error: 'Vui lòng nhập link Group Facebook' });
    }
    const item = db.addTargetGroup({ name, groupUrl });
    return res.json({ success: true, item });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/seeding/groups/:id', requireAdmin, (req, res) => {
  try {
    const deleted = db.deleteTargetGroup(req.params.id);
    return res.json({ success: deleted });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ================= CÀI ĐẶT POPUP & TRẠNG THÁI LƯU TRỮ / BACKUP =================

app.get('/api/admin/settings', requireAdmin, (req, res) => {
  try {
    return res.json({ success: true, settings: db.getSettings() });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/settings', requireAdmin, (req, res) => {
  try {
    const settings = db.updateSettings(req.body);
    return res.json({ success: true, settings });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/storage-status', requireAdmin, (req, res) => {
  try {
    return res.json({ success: true, ...db.getStorageStatus() });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/backup', requireAdmin, (req, res) => {
  try {
    const backup = db.exportBackup();
    const dateSlug = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="splink-backup-${dateSlug}.json"`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.send(JSON.stringify(backup, null, 2));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/restore', requireAdmin, (req, res) => {
  try {
    const stats = db.importBackup(req.body);
    return res.json({ success: true, ...stats });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// ================= TRANG QUẢN TRỊ ADMIN (ĐẶT TRƯỚC /:code) =================
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// ================= ROUTE CHUYỂN HƯỚNG /:code (QUAN TRỌNG NHẤT) =================

app.get('/:code', async (req, res) => {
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
      const ogImageUrl = resolveImageUrl(link.image, baseUrl);
      const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(link.title)}</title>
  
  <meta property="og:type" content="product" />
  <meta property="og:url" content="${currentFullUrl}" />
  <meta property="og:title" content="${escapeHtml(link.title)}" />
  <meta property="og:description" content="${escapeHtml(link.description)}" />
  <meta property="og:image" content="${escapeHtml(ogImageUrl)}" />
  <meta property="og:image:width" content="600" />
  <meta property="og:image:height" content="600" />

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(link.title)}" />
  <meta name="twitter:description" content="${escapeHtml(link.description)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImageUrl)}" />
</head>
<body>
  <h1>${escapeHtml(link.title)}</h1>
  <p>${escapeHtml(link.description)}</p>
  <img src="${escapeHtml(ogImageUrl)}" alt="Thumbnail" />
  <script>
    window.location.replace("${link.originalUrl}");
  </script>
</body>
</html>`;
      return res.send(html);
    }

    // Nếu là người dùng thật: tăng click (chờ đồng bộ Cloud tối đa 600ms) và chuyển tiếp 302
    db.incrementClick(link.code);
    await Promise.race([
      db.waitForPendingWrites(),
      new Promise(r => setTimeout(r, 600))
    ]);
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

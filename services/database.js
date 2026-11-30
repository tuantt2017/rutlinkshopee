const fs = require('fs');
const path = require('path');
const os = require('os');

// Xác định thư mục lưu trữ dữ liệu
let DB_DIR = path.join(__dirname, '..', 'data');
let LINKS_FILE = path.join(DB_DIR, 'links.json');
let AFFILIATE_FILE = path.join(DB_DIR, 'affiliates.json');

// Bộ nhớ đệm tạm thời (In-memory fallback nếu hosting chặn quyền ghi file)
let memLinks = [];
let memAffiliates = [];

// Khởi tạo và kiểm tra quyền ghi file
function ensureDb() {
  try {
    if (!fs.existsSync(DB_DIR)) {
      fs.mkdirSync(DB_DIR, { recursive: true });
    }
    // Test thử quyền ghi
    const testFile = path.join(DB_DIR, '.test_write');
    fs.writeFileSync(testFile, 'ok');
    fs.unlinkSync(testFile);
  } catch (err) {
    // Nếu deploy trên Vercel / Serverless (Read-only filesystem) -> Chuyển sang dùng thư mục /tmp của hệ thống
    console.warn('[Database] Thư mục dự án chỉ đọc (Read-only), chuyển sang dùng thư mục tạm OS /tmp');
    DB_DIR = path.join(os.tmpdir(), 'shopee_link_data');
    LINKS_FILE = path.join(DB_DIR, 'links.json');
    AFFILIATE_FILE = path.join(DB_DIR, 'affiliates.json');

    try {
      if (!fs.existsSync(DB_DIR)) {
        fs.mkdirSync(DB_DIR, { recursive: true });
      }
    } catch (e) {
      console.error('[Database] Không thể tạo thư mục /tmp, chuyển sang dùng bộ nhớ RAM');
    }
  }

  // Khởi tạo các file nếu chưa có
  try {
    if (!fs.existsSync(LINKS_FILE)) {
      fs.writeFileSync(LINKS_FILE, JSON.stringify([], null, 2), 'utf-8');
    }
    if (!fs.existsSync(AFFILIATE_FILE)) {
      fs.writeFileSync(AFFILIATE_FILE, JSON.stringify([], null, 2), 'utf-8');
    }
  } catch (e) {
    console.warn('[Database] Chạy ở chế độ In-memory RAM');
  }
}

// Chạy khởi tạo ngay
ensureDb();

// ================= QUẢN LÝ LINK RÚT GỌN =================

function getAllLinks() {
  try {
    ensureDb();
    if (fs.existsSync(LINKS_FILE)) {
      const raw = fs.readFileSync(LINKS_FILE, 'utf-8');
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        memLinks = data;
        return data;
      }
    }
  } catch (err) {
    console.warn('[Database] Đọc file lỗi, sử dụng RAM:', err.message);
  }
  return memLinks;
}

function saveAllLinks(links) {
  memLinks = links;
  try {
    ensureDb();
    fs.writeFileSync(LINKS_FILE, JSON.stringify(links, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Database] Ghi file lỗi (Dùng RAM fallback):', err.message);
  }
}

function findByCode(code) {
  if (!code) return null;
  const links = getAllLinks();
  return links.find(item => item.code && item.code.toLowerCase() === code.toLowerCase());
}

function createLink({ code, originalUrl, title, image, description }) {
  try {
    const links = getAllLinks();
    const existingIndex = links.findIndex(l => l.code && l.code.toLowerCase() === code.toLowerCase());
    
    const newRecord = {
      code,
      originalUrl,
      title: title || 'Sản phẩm Shopee',
      image: image || '',
      description: description || 'Xem chi tiết sản phẩm trên Shopee',
      clicks: 0,
      createdAt: new Date().toISOString()
    };

    if (existingIndex >= 0) {
      links[existingIndex] = { ...links[existingIndex], ...newRecord };
    } else {
      links.unshift(newRecord);
    }

    saveAllLinks(links);
    return newRecord;
  } catch (err) {
    console.error('[Database] Lỗi trong createLink:', err.message);
    // Vẫn trả về bản ghi để request không bị treo
    return {
      code,
      originalUrl,
      title: title || 'Sản phẩm Shopee',
      image: image || '',
      description: description || 'Xem chi tiết sản phẩm trên Shopee',
      clicks: 0,
      createdAt: new Date().toISOString()
    };
  }
}

function incrementClick(code) {
  try {
    const links = getAllLinks();
    const link = links.find(l => l.code && l.code.toLowerCase() === code.toLowerCase());
    if (link) {
      link.clicks = (link.clicks || 0) + 1;
      link.lastClickedAt = new Date().toISOString();
      saveAllLinks(links);
    }
    return link;
  } catch (err) {
    console.error('[Database] Lỗi incrementClick:', err.message);
    return null;
  }
}

function deleteLink(code) {
  try {
    const links = getAllLinks();
    const filtered = links.filter(l => l.code && l.code.toLowerCase() !== code.toLowerCase());
    saveAllLinks(filtered);
    return filtered.length !== links.length;
  } catch (err) {
    console.error('[Database] Lỗi deleteLink:', err.message);
    return false;
  }
}

// ================= QUẢN LÝ SẢN PHẨM TIẾP THỊ LIÊN KẾT (AFFILIATE) =================

function getAllAffiliates() {
  try {
    ensureDb();
    if (fs.existsSync(AFFILIATE_FILE)) {
      const raw = fs.readFileSync(AFFILIATE_FILE, 'utf-8');
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        memAffiliates = data;
        return data;
      }
    }
  } catch (err) {
    console.warn('[Database] Đọc affiliates lỗi, sử dụng RAM:', err.message);
  }
  return memAffiliates;
}

function saveAllAffiliates(items) {
  memAffiliates = items;
  try {
    ensureDb();
    fs.writeFileSync(AFFILIATE_FILE, JSON.stringify(items, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Database] Ghi affiliates lỗi, sử dụng RAM:', err.message);
  }
}

function addAffiliateProduct({ title, price, image, affiliateUrl }) {
  try {
    const items = getAllAffiliates();
    const newItem = {
      id: 'aff_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 5),
      title: title || 'Sản phẩm Shopee gợi ý',
      price: price || 'Giá tốt hôm nay',
      image: image || '',
      affiliateUrl: affiliateUrl.trim(),
      clicks: 0,
      createdAt: new Date().toISOString()
    };

    items.unshift(newItem);
    saveAllAffiliates(items);
    return newItem;
  } catch (err) {
    console.error('[Database] Lỗi addAffiliateProduct:', err.message);
    return null;
  }
}

function incrementAffiliateClick(id) {
  try {
    const items = getAllAffiliates();
    const item = items.find(i => i.id === id);
    if (item) {
      item.clicks = (item.clicks || 0) + 1;
      saveAllAffiliates(items);
    }
    return item;
  } catch (err) {
    console.error('[Database] Lỗi incrementAffiliateClick:', err.message);
    return null;
  }
}

function deleteAffiliateProduct(id) {
  try {
    const items = getAllAffiliates();
    const filtered = items.filter(i => i.id !== id);
    saveAllAffiliates(filtered);
    return filtered.length !== items.length;
  } catch (err) {
    console.error('[Database] Lỗi deleteAffiliateProduct:', err.message);
    return false;
  }
}

module.exports = {
  getAllLinks,
  findByCode,
  createLink,
  incrementClick,
  deleteLink,
  getAllAffiliates,
  addAffiliateProduct,
  incrementAffiliateClick,
  deleteAffiliateProduct
};

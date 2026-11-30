const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '..', 'data');
const LINKS_FILE = path.join(DB_DIR, 'links.json');
const AFFILIATE_FILE = path.join(DB_DIR, 'affiliates.json');

// Đảm bảo thư mục data và các file tồn tại
function ensureDb() {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  if (!fs.existsSync(LINKS_FILE)) {
    fs.writeFileSync(LINKS_FILE, JSON.stringify([], null, 2), 'utf-8');
  }
  if (!fs.existsSync(AFFILIATE_FILE)) {
    fs.writeFileSync(AFFILIATE_FILE, JSON.stringify([], null, 2), 'utf-8');
  }
}

// ================= QUẢN LÝ LINK RÚT GỌN =================

function getAllLinks() {
  ensureDb();
  try {
    const raw = fs.readFileSync(LINKS_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Lỗi đọc database links:', err);
    return [];
  }
}

function saveAllLinks(links) {
  ensureDb();
  fs.writeFileSync(LINKS_FILE, JSON.stringify(links, null, 2), 'utf-8');
}

function findByCode(code) {
  const links = getAllLinks();
  return links.find(item => item.code.toLowerCase() === code.toLowerCase());
}

function createLink({ code, originalUrl, title, image, description }) {
  const links = getAllLinks();
  const existingIndex = links.findIndex(l => l.code.toLowerCase() === code.toLowerCase());
  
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
}

function incrementClick(code) {
  const links = getAllLinks();
  const link = links.find(l => l.code.toLowerCase() === code.toLowerCase());
  if (link) {
    link.clicks = (link.clicks || 0) + 1;
    link.lastClickedAt = new Date().toISOString();
    saveAllLinks(links);
  }
  return link;
}

function deleteLink(code) {
  const links = getAllLinks();
  const filtered = links.filter(l => l.code.toLowerCase() !== code.toLowerCase());
  saveAllLinks(filtered);
  return filtered.length !== links.length;
}

// ================= QUẢN LÝ SẢN PHẨM TIẾP THỊ LIÊN KẾT (AFFILIATE) =================

function getAllAffiliates() {
  ensureDb();
  try {
    const raw = fs.readFileSync(AFFILIATE_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Lỗi đọc database affiliates:', err);
    return [];
  }
}

function saveAllAffiliates(items) {
  ensureDb();
  fs.writeFileSync(AFFILIATE_FILE, JSON.stringify(items, null, 2), 'utf-8');
}

function addAffiliateProduct({ title, price, image, affiliateUrl }) {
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

  items.unshift(newItem); // Thêm lên đầu
  saveAllAffiliates(items);
  return newItem;
}

function incrementAffiliateClick(id) {
  const items = getAllAffiliates();
  const item = items.find(i => i.id === id);
  if (item) {
    item.clicks = (item.clicks || 0) + 1;
    saveAllAffiliates(items);
  }
  return item;
}

function deleteAffiliateProduct(id) {
  const items = getAllAffiliates();
  const filtered = items.filter(i => i.id !== id);
  saveAllAffiliates(filtered);
  return filtered.length !== items.length;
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

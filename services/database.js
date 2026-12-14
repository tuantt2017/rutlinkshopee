const fs = require('fs');
const path = require('path');
const os = require('os');
const axios = require('axios');

const BUNDLED_DATA_DIR = path.join(__dirname, '..', 'data');
const CONFIGURED_DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : null;

// Hỗ trợ cả Upstash Redis REST lẫn Vercel KV REST
const KV_URL = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
const KV_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const HAS_CLOUD_KV = Boolean(KV_URL && KV_TOKEN);

const KV_KEYS = {
  links: 'splink:links',
  affiliates: 'splink:affiliates',
  seeding: 'splink:seeding',
  settings: 'splink:settings'
};

let DB_DIR = CONFIGURED_DATA_DIR || BUNDLED_DATA_DIR;
let LINKS_FILE = path.join(DB_DIR, 'links.json');
let AFFILIATE_FILE = path.join(DB_DIR, 'affiliates.json');
let SEEDING_FILE = path.join(DB_DIR, 'seeding.json');
let SETTINGS_FILE = path.join(DB_DIR, 'settings.json');
let storageMode = HAS_CLOUD_KV
  ? 'cloud_kv'
  : CONFIGURED_DATA_DIR
    ? 'persistent_dir'
    : 'local_disk';

const DEFAULT_SEEDING_TEMPLATES = [
  {
    id: 'tpl_review_1',
    name: 'Khách đã mua review tự nhiên',
    content: '{Mình|Nhà mình|Đợt trước mình} cũng mới {mua|đặt|săn} {product} bên shop này dùng {ổn lắm|khá ok|bền phết}, giá tầm {price}. Bạn tham khảo thử xem nhé: {link}'
  },
  {
    id: 'tpl_sale_2',
    name: 'Chia sẻ săn sale giá hời',
    content: '{Chỗ này|Shop này|Link này} đang có {ưu đãi|giá tốt|mã giảm} cho {product} còn khoảng {price} {nè|đó|nha} bạn, mình hay mua ở đây thấy giao nhanh: {link}'
  },
  {
    id: 'tpl_short_3',
    name: 'Ngắn gọn đúng trọng tâm',
    content: 'Bạn xem thử mẫu {product} này nhé, {nhiều người mua đánh giá tốt lắm|thấy feedback khá ổn áp}: {link}'
  },
  {
    id: 'tpl_careful_4',
    name: 'Góp ý nhiệt tình cho người hỏi',
    content: '{Nếu bạn tìm|Mình thấy} dòng {product} tầm giá {price} dùng {rất ổn|đáng tiền} trong phân khúc. Mình để link shop uy tín ở đây cho bạn {tiện xem|tham khảo} nhé: {link}'
  }
];

function createDefaultSeedingState() {
  return {
    templates: DEFAULT_SEEDING_TEMPLATES.map(t => ({ ...t })),
    history: [],
    groups: []
  };
}

function readBundledJson(filename, fallbackValue) {
  try {
    const filePath = path.join(BUNDLED_DATA_DIR, filename);
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch (e) {}
  return fallbackValue;
}

// Khởi tạo bộ nhớ đệm từ file đóng gói sẵn (làm dữ liệu mồi ban đầu nếu chưa có Cloud KV)
let memLinks = readBundledJson('links.json', []);
if (!Array.isArray(memLinks)) memLinks = [];

let memAffiliates = readBundledJson('affiliates.json', []);
if (!Array.isArray(memAffiliates)) memAffiliates = [];

function createDefaultSettings() {
  return {
    popupEnabled: true,
    popupDelaySeconds: 4,
    popupCooldownMinutes: 0,
    popupHeadline: '🔥 Gợi ý Deal Hot Shopee Hôm Nay'
  };
}

let memSeeding = readBundledJson('seeding.json', createDefaultSeedingState());
if (!memSeeding || typeof memSeeding !== 'object') memSeeding = createDefaultSeedingState();

let memSettings = readBundledJson('settings.json', createDefaultSettings());
if (!memSettings || typeof memSettings !== 'object') memSettings = createDefaultSettings();

let lastCloudSyncAt = 0;
let syncPromise = null;
const pendingWrites = new Set();

function ensureDb() {
  try {
    if (!fs.existsSync(DB_DIR)) {
      fs.mkdirSync(DB_DIR, { recursive: true });
    }
    const testFile = path.join(DB_DIR, '.test_write');
    fs.writeFileSync(testFile, 'ok');
    fs.unlinkSync(testFile);
  } catch (err) {
    // Hosting chỉ đọc (Vercel) -> Fallback sang /tmp
    if (!HAS_CLOUD_KV) storageMode = 'ephemeral_tmp';
    DB_DIR = path.join(os.tmpdir(), 'shopee_link_data');
    LINKS_FILE = path.join(DB_DIR, 'links.json');
    AFFILIATE_FILE = path.join(DB_DIR, 'affiliates.json');
    SEEDING_FILE = path.join(DB_DIR, 'seeding.json');
    SETTINGS_FILE = path.join(DB_DIR, 'settings.json');

    try {
      if (!fs.existsSync(DB_DIR)) {
        fs.mkdirSync(DB_DIR, { recursive: true });
      }
    } catch (e) {
      if (!HAS_CLOUD_KV) storageMode = 'memory_only';
    }
  }

  // Chỉ chép dữ liệu mồi nếu file ở đích CHƯA tồn tại (không bao giờ ghi đè dữ liệu hiện có)
  try {
    if (!fs.existsSync(LINKS_FILE)) {
      fs.writeFileSync(LINKS_FILE, JSON.stringify(memLinks, null, 2), 'utf-8');
    }
    if (!fs.existsSync(AFFILIATE_FILE)) {
      fs.writeFileSync(AFFILIATE_FILE, JSON.stringify(memAffiliates, null, 2), 'utf-8');
    }
    if (!fs.existsSync(SEEDING_FILE)) {
      fs.writeFileSync(SEEDING_FILE, JSON.stringify(memSeeding, null, 2), 'utf-8');
    }
    if (!fs.existsSync(SETTINGS_FILE)) {
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(memSettings, null, 2), 'utf-8');
    }
  } catch (e) {
    if (!HAS_CLOUD_KV) storageMode = 'memory_only';
  }
}

ensureDb();

// ================= ĐỒNG BỘ CLOUD KV (UPSTASH REDIS / VERCEL KV) =================

async function kvGet(key) {
  if (!HAS_CLOUD_KV) return undefined;
  const res = await axios.get(`${KV_URL}/get/${encodeURIComponent(key)}`, {
    timeout: 3000,
    headers: { Authorization: `Bearer ${KV_TOKEN}` }
  });
  if (res.data && res.data.result !== null && res.data.result !== undefined) {
    return typeof res.data.result === 'string' ? JSON.parse(res.data.result) : res.data.result;
  }
  return null;
}

async function kvSet(key, value) {
  if (!HAS_CLOUD_KV) return;
  await axios.post(
    `${KV_URL}/set/${encodeURIComponent(key)}`,
    JSON.stringify(value),
    {
      timeout: 3000,
      headers: {
        Authorization: `Bearer ${KV_TOKEN}`,
        'Content-Type': 'text/plain; charset=utf-8'
      }
    }
  );
}

function trackWrite(promise) {
  pendingWrites.add(promise);
  promise.finally(() => pendingWrites.delete(promise));
}

function persistKeyToCloud(key, value) {
  if (!HAS_CLOUD_KV) return;
  const p = kvSet(key, value).catch(err => {
    console.warn(`[CloudKV] Lỗi ghi ${key}:`, err.message);
  });
  trackWrite(p);
}

async function waitForPendingWrites() {
  if (pendingWrites.size === 0) return;
  await Promise.allSettled(Array.from(pendingWrites));
}

/**
 * Kéo dữ liệu mới nhất từ Cloud KV về RAM (đảm bảo sống qua mọi lần deploy/redeploy)
 */
async function ensureSynced(force = false) {
  if (!HAS_CLOUD_KV) return;
  const now = Date.now();
  if (!force && lastCloudSyncAt > 0 && now - lastCloudSyncAt < 10000) {
    return;
  }
  if (syncPromise) return syncPromise;

  syncPromise = (async () => {
    try {
      const [cloudLinks, cloudAffiliates, cloudSeeding, cloudSettings] = await Promise.all([
        kvGet(KV_KEYS.links),
        kvGet(KV_KEYS.affiliates),
        kvGet(KV_KEYS.seeding),
        kvGet(KV_KEYS.settings)
      ]);

      if (Array.isArray(cloudLinks)) {
        memLinks = cloudLinks;
      } else {
        await kvSet(KV_KEYS.links, memLinks);
      }

      if (Array.isArray(cloudAffiliates)) {
        memAffiliates = cloudAffiliates;
      } else {
        await kvSet(KV_KEYS.affiliates, memAffiliates);
      }

      if (cloudSeeding && typeof cloudSeeding === 'object') {
        memSeeding = {
          templates:
            Array.isArray(cloudSeeding.templates) && cloudSeeding.templates.length > 0
              ? cloudSeeding.templates
              : DEFAULT_SEEDING_TEMPLATES,
          history: Array.isArray(cloudSeeding.history) ? cloudSeeding.history : [],
          groups: Array.isArray(cloudSeeding.groups) ? cloudSeeding.groups : []
        };
      } else {
        await kvSet(KV_KEYS.seeding, memSeeding);
      }

      if (cloudSettings && typeof cloudSettings === 'object') {
        memSettings = { ...createDefaultSettings(), ...cloudSettings };
      } else {
        await kvSet(KV_KEYS.settings, memSettings);
      }

      lastCloudSyncAt = Date.now();
    } catch (err) {
      console.warn('[CloudKV] Không đồng bộ được, dùng dữ liệu cache hiện tại:', err.message);
    } finally {
      syncPromise = null;
    }
  })();

  return syncPromise;
}

function getStorageStatus() {
  const isHostedCloud = Boolean(
    process.env.VERCEL || process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.FLY_APP_NAME
  );
  const persistent =
    storageMode === 'cloud_kv' ||
    storageMode === 'persistent_dir' ||
    (storageMode === 'local_disk' && !isHostedCloud);

  return {
    mode: storageMode,
    persistent,
    isHostedCloud,
    hasCloudKv: HAS_CLOUD_KV,
    dataDir: HAS_CLOUD_KV ? 'Upstash / Vercel KV Cloud' : DB_DIR
  };
}

// ================= QUẢN LÝ LINK RÚT GỌN =================

function getAllLinks() {
  if (HAS_CLOUD_KV && lastCloudSyncAt > 0) return memLinks;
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
  persistKeyToCloud(KV_KEYS.links, links);
  try {
    ensureDb();
    fs.writeFileSync(LINKS_FILE, JSON.stringify(links, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Database] Ghi file lỗi (Dùng RAM/Cloud fallback):', err.message);
  }
}

function findByCode(code) {
  if (!code) return null;
  const links = getAllLinks();
  return links.find(item => item.code && item.code.toLowerCase() === code.toLowerCase());
}

function getTodayDateKeyVN(dateInput = new Date()) {
  const vnTime = new Date(dateInput.getTime() + 7 * 60 * 60 * 1000);
  return vnTime.toISOString().slice(0, 10);
}

function getLinkTodayClicks(link) {
  if (!link || !link.clicksByDate || typeof link.clicksByDate !== 'object') return 0;
  return link.clicksByDate[getTodayDateKeyVN()] || 0;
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
      clicksByDate: {},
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
    return {
      code,
      originalUrl,
      title: title || 'Sản phẩm Shopee',
      image: image || '',
      description: description || 'Xem chi tiết sản phẩm trên Shopee',
      clicks: 0,
      clicksByDate: {},
      createdAt: new Date().toISOString()
    };
  }
}

function incrementClick(code) {
  try {
    const links = getAllLinks();
    const link = links.find(l => l.code && l.code.toLowerCase() === code.toLowerCase());
    if (link) {
      const todayKey = getTodayDateKeyVN();
      link.clicks = (link.clicks || 0) + 1;
      const daily = link.clicksByDate && typeof link.clicksByDate === 'object' ? link.clicksByDate : {};
      daily[todayKey] = (daily[todayKey] || 0) + 1;

      // Giữ tối đa 14 ngày gần nhất để dữ liệu luôn gọn nhẹ
      const sortedKeys = Object.keys(daily).sort().slice(-14);
      const trimmedDaily = {};
      sortedKeys.forEach(k => {
        trimmedDaily[k] = daily[k];
      });
      link.clicksByDate = trimmedDaily;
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

function clearAllLinks() {
  try {
    saveAllLinks([]);
    return true;
  } catch (err) {
    console.error('[Database] Lỗi clearAllLinks:', err.message);
    return false;
  }
}

// ================= QUẢN LÝ SẢN PHẨM TIẾP THỊ LIÊN KẾT (AFFILIATE) =================

function getAllAffiliates() {
  if (HAS_CLOUD_KV && lastCloudSyncAt > 0) return memAffiliates;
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
  persistKeyToCloud(KV_KEYS.affiliates, items);
  try {
    ensureDb();
    fs.writeFileSync(AFFILIATE_FILE, JSON.stringify(items, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Database] Ghi affiliates lỗi, sử dụng RAM/Cloud:', err.message);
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

function updateAffiliateProduct(id, { title, price, image, affiliateUrl }) {
  try {
    const items = getAllAffiliates();
    const idx = items.findIndex(i => i.id === id);
    if (idx < 0) return null;

    const current = items[idx];
    items[idx] = {
      ...current,
      title: title !== undefined && title !== '' ? title.trim() : current.title,
      price: price !== undefined && price !== '' ? price.trim() : current.price,
      image: image !== undefined ? image.trim() : current.image,
      affiliateUrl: affiliateUrl !== undefined && affiliateUrl !== '' ? affiliateUrl.trim() : current.affiliateUrl
    };
    saveAllAffiliates(items);
    return items[idx];
  } catch (err) {
    console.error('[Database] Lỗi updateAffiliateProduct:', err.message);
    return null;
  }
}

function moveAffiliateToTop(id) {
  try {
    const items = getAllAffiliates();
    const idx = items.findIndex(i => i.id === id);
    if (idx < 0) return null;
    const [target] = items.splice(idx, 1);
    items.unshift(target);
    saveAllAffiliates(items);
    return target;
  } catch (err) {
    console.error('[Database] Lỗi moveAffiliateToTop:', err.message);
    return null;
  }
}

// ================= QUẢN LÝ CÔNG CỤ SEEDING =================

function normalizePostUrl(rawUrl = '') {
  try {
    const parsed = new URL(rawUrl.trim());
    const dropParams = ['__cft__[0]', '__tn__', 'fbclid', 'mibextid', 'ref', 'fs'];
    dropParams.forEach(p => parsed.searchParams.delete(p));
    const clean = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    const qs = parsed.searchParams.toString();
    return qs ? `${clean}?${qs}` : clean;
  } catch (e) {
    return (rawUrl || '').trim().replace(/\/+$/, '');
  }
}

function getSeedingData() {
  if (HAS_CLOUD_KV && lastCloudSyncAt > 0) return memSeeding;
  try {
    ensureDb();
    if (fs.existsSync(SEEDING_FILE)) {
      const raw = fs.readFileSync(SEEDING_FILE, 'utf-8');
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        memSeeding = {
          templates: Array.isArray(data.templates) && data.templates.length > 0 ? data.templates : DEFAULT_SEEDING_TEMPLATES,
          history: Array.isArray(data.history) ? data.history : [],
          groups: Array.isArray(data.groups) ? data.groups : []
        };
        return memSeeding;
      }
    }
  } catch (err) {
    console.warn('[Database] Đọc seeding lỗi, sử dụng RAM:', err.message);
  }
  return memSeeding;
}

function saveSeedingData(data) {
  memSeeding = data;
  persistKeyToCloud(KV_KEYS.seeding, data);
  try {
    ensureDb();
    fs.writeFileSync(SEEDING_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Database] Ghi seeding lỗi, sử dụng RAM/Cloud:', err.message);
  }
}

function addSeedingTemplate({ name, content }) {
  const data = getSeedingData();
  const newTpl = {
    id: 'tpl_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 5),
    name: (name || 'Mẫu bình luận mới').trim(),
    content: (content || '').trim()
  };
  data.templates.unshift(newTpl);
  saveSeedingData(data);
  return newTpl;
}

function deleteSeedingTemplate(id) {
  const data = getSeedingData();
  const before = data.templates.length;
  data.templates = data.templates.filter(t => t.id !== id);
  saveSeedingData(data);
  return data.templates.length !== before;
}

function addSeedingHistory({ postUrl, note, keyword, shortCode, shortUrl, commentText, status }) {
  const data = getSeedingData();
  const cleanUrl = normalizePostUrl(postUrl);
  const existing = data.history.find(h => h.normalizedUrl === cleanUrl);

  const record = {
    id: existing ? existing.id : 'seed_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 5),
    postUrl: (postUrl || '').trim(),
    normalizedUrl: cleanUrl,
    note: (note || '').trim(),
    keyword: (keyword || '').trim(),
    shortCode: (shortCode || '').trim(),
    shortUrl: (shortUrl || '').trim(),
    commentText: (commentText || '').trim(),
    status: status || 'commented',
    createdAt: new Date().toISOString()
  };

  if (existing) {
    data.history = data.history.map(h => (h.id === existing.id ? record : h));
  } else {
    data.history.unshift(record);
  }
  saveSeedingData(data);
  return { record, updatedExisting: !!existing };
}

function updateSeedingHistoryStatus(id, status) {
  const data = getSeedingData();
  const item = data.history.find(h => h.id === id);
  if (!item) return null;
  item.status = status;
  saveSeedingData(data);
  return item;
}

function deleteSeedingHistory(id) {
  const data = getSeedingData();
  const before = data.history.length;
  data.history = data.history.filter(h => h.id !== id);
  saveSeedingData(data);
  return data.history.length !== before;
}

function extractGroupIdentifier(groupUrl = '') {
  const match = groupUrl.match(/facebook\.com\/groups\/([^/?#]+)/i);
  return match ? match[1] : '';
}

function addTargetGroup({ name, groupUrl }) {
  const data = getSeedingData();
  const cleanUrl = (groupUrl || '').trim().replace(/\/+$/, '');
  const groupId = extractGroupIdentifier(cleanUrl);
  const newGroup = {
    id: 'grp_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 5),
    name: (name || groupId || 'Group Facebook').trim(),
    groupUrl: cleanUrl,
    groupId
  };
  data.groups.unshift(newGroup);
  saveSeedingData(data);
  return newGroup;
}

function deleteTargetGroup(id) {
  const data = getSeedingData();
  const before = data.groups.length;
  data.groups = data.groups.filter(g => g.id !== id);
  saveSeedingData(data);
  return data.groups.length !== before;
}

// ================= CÀI ĐẶT POPUP GỢI Ý DEAL SHOPEE =================

function getSettings() {
  if (HAS_CLOUD_KV && lastCloudSyncAt > 0) return memSettings;
  try {
    ensureDb();
    if (fs.existsSync(SETTINGS_FILE)) {
      const raw = fs.readFileSync(SETTINGS_FILE, 'utf-8');
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        memSettings = { ...createDefaultSettings(), ...data };
        return memSettings;
      }
    }
  } catch (err) {
    console.warn('[Database] Đọc settings lỗi, sử dụng RAM:', err.message);
  }
  return memSettings;
}

function saveSettings(settings) {
  memSettings = settings;
  persistKeyToCloud(KV_KEYS.settings, settings);
  try {
    ensureDb();
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Database] Ghi settings lỗi, sử dụng RAM/Cloud:', err.message);
  }
}

function updateSettings(partial = {}) {
  const current = getSettings();
  const delayNum = parseInt(partial.popupDelaySeconds, 10);
  const cooldownNum = parseInt(partial.popupCooldownMinutes, 10);

  const next = {
    popupEnabled: partial.popupEnabled !== undefined ? Boolean(partial.popupEnabled) : current.popupEnabled,
    popupDelaySeconds: !Number.isNaN(delayNum) ? Math.min(Math.max(delayNum, 0), 15) : current.popupDelaySeconds,
    popupCooldownMinutes: !Number.isNaN(cooldownNum) ? Math.min(Math.max(cooldownNum, 0), 120) : current.popupCooldownMinutes,
    popupHeadline:
      typeof partial.popupHeadline === 'string' && partial.popupHeadline.trim()
        ? partial.popupHeadline.trim()
        : current.popupHeadline
  };

  saveSettings(next);
  return next;
}

// ================= XUẤT / NHẬP BACKUP TOÀN BỘ CẤU HÌNH =================

function exportBackup() {
  return {
    exportedAt: new Date().toISOString(),
    links: getAllLinks(),
    affiliates: getAllAffiliates(),
    seeding: getSeedingData(),
    settings: getSettings()
  };
}

function importBackup(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Dữ liệu backup không hợp lệ');
  }
  if (Array.isArray(payload.links)) {
    saveAllLinks(payload.links);
  }
  if (Array.isArray(payload.affiliates)) {
    saveAllAffiliates(payload.affiliates);
  }
  if (payload.seeding && typeof payload.seeding === 'object') {
    const current = getSeedingData();
    saveSeedingData({
      templates: Array.isArray(payload.seeding.templates) ? payload.seeding.templates : current.templates,
      history: Array.isArray(payload.seeding.history) ? payload.seeding.history : current.history,
      groups: Array.isArray(payload.seeding.groups) ? payload.seeding.groups : current.groups
    });
  }
  if (payload.settings && typeof payload.settings === 'object') {
    updateSettings(payload.settings);
  }
  return {
    linksCount: getAllLinks().length,
    affiliatesCount: getAllAffiliates().length,
    historyCount: getSeedingData().history.length
  };
}

module.exports = {
  ensureSynced,
  waitForPendingWrites,
  getStorageStatus,
  getAllLinks,
  findByCode,
  createLink,
  incrementClick,
  getTodayDateKeyVN,
  getLinkTodayClicks,
  deleteLink,
  clearAllLinks,
  getAllAffiliates,
  addAffiliateProduct,
  incrementAffiliateClick,
  deleteAffiliateProduct,
  updateAffiliateProduct,
  moveAffiliateToTop,
  getSeedingData,
  normalizePostUrl,
  addSeedingTemplate,
  deleteSeedingTemplate,
  addSeedingHistory,
  updateSeedingHistoryStatus,
  deleteSeedingHistory,
  addTargetGroup,
  deleteTargetGroup,
  getSettings,
  updateSettings,
  exportBackup,
  importBackup
};

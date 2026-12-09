const originalUrlInput = document.getElementById('originalUrl');
const btnPreview = document.getElementById('btnPreview');
const previewCard = document.getElementById('previewCard');
const previewImg = document.getElementById('previewImg');
const previewTitle = document.getElementById('previewTitle');
const previewDesc = document.getElementById('previewDesc');
const btnEditToggle = document.getElementById('btnEditToggle');
const editFields = document.getElementById('editFields');
const editTitle = document.getElementById('editTitle');
const editImage = document.getElementById('editImage');
const editDesc = document.getElementById('editDesc');

const customCodeInput = document.getElementById('customCode');
const domainPrefix = document.getElementById('domainPrefix');
const btnShorten = document.getElementById('btnShorten');
const resultBox = document.getElementById('resultBox');
const shortenedUrlInput = document.getElementById('shortenedUrl');
const btnCopy = document.getElementById('btnCopy');
const btnTestLink = document.getElementById('btnTestLink');
const btnFbDebugger = document.getElementById('btnFbDebugger');

const affiliateSection = document.getElementById('affiliateSection');
const affiliateGrid = document.getElementById('affiliateGrid');
const affiliateTotalBadge = document.getElementById('affiliateTotalBadge');
const affiliateSearchInput = document.getElementById('affiliateSearchInput');
const affiliateEmptyFilter = document.getElementById('affiliateEmptyFilter');
const affiliateShowMoreWrap = document.getElementById('affiliateShowMoreWrap');
const btnShowMoreAffiliates = document.getElementById('btnShowMoreAffiliates');

// Popup Deal Shopee Elements
const dealPopupModal = document.getElementById('dealPopupModal');
const dealPopupHeadline = document.getElementById('dealPopupHeadline');
const dealPopupCountdownBadge = document.getElementById('dealPopupCountdownBadge');
const dealPopupImg = document.getElementById('dealPopupImg');
const dealPopupTitle = document.getElementById('dealPopupTitle');
const dealPopupPrice = document.getElementById('dealPopupPrice');
const btnPopupViewDeal = document.getElementById('btnPopupViewDeal');
const btnPopupReceiveLink = document.getElementById('btnPopupReceiveLink');

let popupSettings = {
  popupEnabled: true,
  popupDelaySeconds: 4,
  popupCooldownMinutes: 0,
  popupHeadline: '🔥 Gợi ý Deal Hot Shopee Hôm Nay'
};
let lastPopupDealIndex = -1;
let activePopupDealItem = null;
let popupCountdownTimer = null;

// Cập nhật tiền tố domain trên giao diện
domainPrefix.textContent = `${window.location.host}/`;

const DEFAULT_SHOPEE_IMG = '/images/shopee-default.png';
let lastFetchedUrl = '';

function resetPreviewState() {
  lastFetchedUrl = '';
  previewCard.classList.add('hidden');
  editFields.classList.add('hidden');
  btnEditToggle.textContent = 'Chỉnh sửa';
  previewTitle.textContent = '';
  previewImg.src = DEFAULT_SHOPEE_IMG;
  previewDesc.textContent = '';
  editTitle.value = '';
  editImage.value = '';
  editDesc.value = '';
}

previewImg.addEventListener('error', () => {
  if (!previewImg.src.endsWith(DEFAULT_SHOPEE_IMG)) {
    previewImg.src = DEFAULT_SHOPEE_IMG;
  }
});

// Hàm lấy thông tin sản phẩm rút gọn
async function fetchPreview(force = false) {
  const url = originalUrlInput.value.trim();
  if (!url || (!force && url === lastFetchedUrl)) return;

  lastFetchedUrl = url;
  btnPreview.disabled = true;
  btnPreview.querySelector('.btn-text').textContent = 'Đang tải...';

  // Hủy request sau 7 giây nếu quá tải
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch('/api/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    
    const data = await res.json();

    if (data.success && (data.title || data.image)) {
      applyPreview(data.title, data.image, data.description);
      previewCard.classList.remove('hidden');
      editFields.classList.add('hidden');
      btnEditToggle.textContent = 'Chỉnh sửa';
    } else {
      // Không load được đầy đủ -> dùng tên (nếu có từ URL slug) + ảnh Shopee mặc định hợp lý, mở khung chỉnh sửa
      applyPreview(
        data.title || 'Sản phẩm chính hãng trên Shopee',
        data.image || DEFAULT_SHOPEE_IMG,
        data.description || 'Ưu đãi giá tốt, miễn phí vận chuyển. Xem chi tiết ngay trên Shopee!'
      );
      previewCard.classList.remove('hidden');
      editFields.classList.remove('hidden');
      btnEditToggle.textContent = 'Ẩn sửa';
    }
  } catch (err) {
    console.warn('Không tải được tin:', err.message);
    applyPreview(
      'Sản phẩm chính hãng trên Shopee',
      DEFAULT_SHOPEE_IMG,
      'Ưu đãi giá tốt, miễn phí vận chuyển. Xem chi tiết ngay trên Shopee!'
    );
    previewCard.classList.remove('hidden');
    editFields.classList.remove('hidden');
    btnEditToggle.textContent = 'Ẩn sửa';
  } finally {
    clearTimeout(timeoutId);
    btnPreview.disabled = false;
    btnPreview.querySelector('.btn-text').textContent = 'Lấy tin';
  }
}

btnPreview.addEventListener('click', () => fetchPreview(true));

originalUrlInput.addEventListener('input', () => {
  const current = originalUrlInput.value.trim();
  if (lastFetchedUrl && current !== lastFetchedUrl) {
    resetPreviewState();
  }
});

originalUrlInput.addEventListener('paste', () => {
  setTimeout(() => fetchPreview(true), 200);
});

btnEditToggle.addEventListener('click', () => {
  editFields.classList.toggle('hidden');
  btnEditToggle.textContent = editFields.classList.contains('hidden') ? 'Chỉnh sửa' : 'Ẩn sửa';
});

editTitle.addEventListener('input', () => { previewTitle.textContent = editTitle.value || 'Sản phẩm chính hãng trên Shopee'; });
editImage.addEventListener('input', () => { previewImg.src = editImage.value.trim() || DEFAULT_SHOPEE_IMG; });
editDesc.addEventListener('input', () => { previewDesc.textContent = editDesc.value || 'Xem ngay trên Shopee'; });

function applyPreview(title, image, desc) {
  const safeTitle = title || 'Sản phẩm chính hãng trên Shopee';
  const safeImg = image || DEFAULT_SHOPEE_IMG;
  const safeDesc = desc || 'Ưu đãi giá tốt, miễn phí vận chuyển. Xem chi tiết ngay trên Shopee!';

  previewTitle.textContent = safeTitle;
  previewImg.src = safeImg;
  previewDesc.textContent = safeDesc;

  editTitle.value = safeTitle;
  editImage.value = safeImg === DEFAULT_SHOPEE_IMG ? '' : safeImg;
  editDesc.value = safeDesc;
}

function shouldShowDealPopup() {
  if (!popupSettings.popupEnabled || popupSettings.popupDelaySeconds <= 0) return false;
  if (!Array.isArray(allAffiliateItems) || allAffiliateItems.length === 0) return false;

  const cooldownMin = Number(popupSettings.popupCooldownMinutes) || 0;
  if (cooldownMin > 0) {
    const lastTs = parseInt(localStorage.getItem('last_deal_popup_at') || '0', 10);
    if (lastTs && Date.now() - lastTs < cooldownMin * 60 * 1000) {
      return false;
    }
  }
  return true;
}

function pickDealProduct() {
  if (allAffiliateItems.length === 1) return allAffiliateItems[0];
  let idx = Math.floor(Math.random() * allAffiliateItems.length);
  if (idx === lastPopupDealIndex) {
    idx = (idx + 1) % allAffiliateItems.length;
  }
  lastPopupDealIndex = idx;
  return allAffiliateItems[idx];
}

function closeDealPopup() {
  if (popupCountdownTimer) {
    clearInterval(popupCountdownTimer);
    popupCountdownTimer = null;
  }
  if (dealPopupModal) dealPopupModal.classList.add('hidden');
}

function openDealPopup() {
  const item = pickDealProduct();
  activePopupDealItem = item;

  dealPopupHeadline.textContent = popupSettings.popupHeadline || '🔥 Gợi ý Deal Hot Shopee Hôm Nay';
  dealPopupTitle.textContent = item.title || 'Sản phẩm Shopee';
  dealPopupPrice.textContent = item.price || 'Ưu đãi Shopee';
  dealPopupImg.src = item.image || DEFAULT_SHOPEE_IMG;
  dealPopupImg.onerror = () => { dealPopupImg.src = DEFAULT_SHOPEE_IMG; };
  btnPopupViewDeal.href = item.affiliateUrl || '#';

  const delay = Math.max(1, Number(popupSettings.popupDelaySeconds) || 4);
  let remaining = delay;
  let apiDone = false;

  dealPopupCountdownBadge.textContent = `${remaining}s`;
  btnPopupReceiveLink.disabled = true;
  btnPopupReceiveLink.classList.remove('ready');
  btnPopupReceiveLink.textContent = `⏳ Đang tạo link (${remaining}s)...`;
  dealPopupModal.classList.remove('hidden');

  if (popupSettings.popupCooldownMinutes > 0) {
    localStorage.setItem('last_deal_popup_at', String(Date.now()));
  }

  const tryUnlock = () => {
    if (remaining <= 0 && apiDone) {
      dealPopupCountdownBadge.textContent = 'Xong';
      btnPopupReceiveLink.disabled = false;
      btnPopupReceiveLink.classList.add('ready');
      btnPopupReceiveLink.textContent = '✅ Nhận Link Rút Gọn Ngay';
    }
  };

  popupCountdownTimer = setInterval(() => {
    remaining -= 1;
    if (remaining > 0) {
      dealPopupCountdownBadge.textContent = `${remaining}s`;
      btnPopupReceiveLink.textContent = apiDone
        ? `⏳ Xem gợi ý (${remaining}s)...`
        : `⏳ Đang tạo link (${remaining}s)...`;
    } else {
      clearInterval(popupCountdownTimer);
      popupCountdownTimer = null;
      dealPopupCountdownBadge.textContent = '0s';
      tryUnlock();
    }
  }, 1000);

  return {
    markApiReady: () => {
      apiDone = true;
      tryUnlock();
    }
  };
}

if (btnPopupViewDeal) {
  btnPopupViewDeal.addEventListener('click', () => {
    if (activePopupDealItem && activePopupDealItem.id) {
      fetch(`/api/affiliates/${encodeURIComponent(activePopupDealItem.id)}/click`, { method: 'POST' }).catch(() => {});
    }
  });
}

if (btnPopupReceiveLink) {
  btnPopupReceiveLink.addEventListener('click', () => {
    closeDealPopup();
    resultBox.classList.remove('hidden');
    resultBox.scrollIntoView({ behavior: 'smooth' });
  });
}

// Bấm nút "Rút Gọn Link Ngay" (Có timeout chống treo & Popup Deal 3-5s)
btnShorten.addEventListener('click', async () => {
  const originalUrl = originalUrlInput.value.trim();
  if (!originalUrl) {
    alert('Vui lòng dán link Shopee trước khi rút gọn!');
    originalUrlInput.focus();
    return;
  }

  btnShorten.disabled = true;
  btnShorten.textContent = 'Đang tạo link...';

  const hasValidPreview = !previewCard.classList.contains('hidden') && lastFetchedUrl === originalUrl;
  const payload = {
    originalUrl,
    customCode: customCodeInput.value.trim() || undefined,
    title: editTitle.value.trim() || (hasValidPreview ? previewTitle.textContent : ''),
    image: editImage.value.trim() || (hasValidPreview ? previewImg.getAttribute('src') : ''),
    description: editDesc.value.trim() || (hasValidPreview ? previewDesc.textContent : '')
  };

  const usingPopup = shouldShowDealPopup();
  const popupHandle = usingPopup ? openDealPopup() : null;

  // Giới hạn thời gian tạo link tối đa 8 giây, tránh đứng im nút
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch('/api/shorten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    let data;
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await res.json();
    } else {
      const text = await res.text();
      throw new Error(`Máy chủ phản hồi lỗi (${res.status}): ${text.substring(0, 100)}`);
    }

    if (!res.ok) {
      closeDealPopup();
      alert(data.error || 'Đã có lỗi xảy ra khi tạo link!');
      return;
    }

    // Gán sẵn kết quả link rút gọn
    shortenedUrlInput.value = data.shortUrl;
    btnTestLink.href = data.shortUrl;
    btnFbDebugger.href = `https://developers.facebook.com/tools/debug/?q=${encodeURIComponent(data.shortUrl)}`;

    if (popupHandle) {
      resultBox.classList.remove('hidden');
      popupHandle.markApiReady();
    } else {
      resultBox.classList.remove('hidden');
      resultBox.scrollIntoView({ behavior: 'smooth' });
    }
  } catch (err) {
    clearTimeout(timeoutId);
    closeDealPopup();
    console.error('Lỗi tạo link:', err);
    if (err.name === 'AbortError') {
      alert('Máy chủ phản hồi chậm do đường truyền. Vui lòng thử lại!');
    } else {
      alert('Lỗi: ' + (err.message || 'Không thể kết nối tới máy chủ'));
    }
  } finally {
    clearTimeout(timeoutId);
    btnShorten.disabled = false;
    btnShorten.textContent = 'Rút Gọn Link Ngay';
  }
});

btnCopy.addEventListener('click', () => {
  shortenedUrlInput.select();
  navigator.clipboard.writeText(shortenedUrlInput.value);
  btnCopy.textContent = '✓ Đã sao chép!';
  setTimeout(() => {
    btnCopy.textContent = 'Sao Chép';
  }, 2000);
});

// ================= TẢI SẢN PHẨM TIẾP THỊ LIÊN KẾT (AFFILIATE) =================

const INITIAL_AFFILIATE_LIMIT = 18;
let allAffiliateItems = [];
let showAllAffiliates = false;

async function loadAffiliateProducts() {
  try {
    const res = await fetch('/api/affiliates');
    const data = await res.json();

    if (data.popupSettings && typeof data.popupSettings === 'object') {
      popupSettings = { ...popupSettings, ...data.popupSettings };
    }

    if (data.success && Array.isArray(data.items) && data.items.length > 0) {
      allAffiliateItems = data.items;
      if (affiliateTotalBadge) {
        affiliateTotalBadge.textContent = allAffiliateItems.length;
      }
      renderAffiliateGrid();
      affiliateSection.classList.remove('hidden');
    } else {
      affiliateSection.classList.add('hidden');
    }
  } catch (err) {
    console.warn('Không thể tải sản phẩm tiếp thị:', err);
  }
}

function renderAffiliateGrid() {
  const keyword = (affiliateSearchInput ? affiliateSearchInput.value : '').trim().toLowerCase();
  const filtered = keyword
    ? allAffiliateItems.filter(item =>
        (item.title || '').toLowerCase().includes(keyword) ||
        (item.price || '').toLowerCase().includes(keyword)
      )
    : allAffiliateItems;

  if (filtered.length === 0) {
    affiliateGrid.innerHTML = '';
    if (affiliateEmptyFilter) affiliateEmptyFilter.classList.remove('hidden');
    if (affiliateShowMoreWrap) affiliateShowMoreWrap.classList.add('hidden');
    return;
  }

  if (affiliateEmptyFilter) affiliateEmptyFilter.classList.add('hidden');

  const visibleItems =
    showAllAffiliates || keyword
      ? filtered
      : filtered.slice(0, INITIAL_AFFILIATE_LIMIT);

  affiliateGrid.innerHTML = visibleItems
    .map(
      item => `
        <div class="product-card" data-id="${escapeHtml(item.id)}" data-url="${escapeHtml(item.affiliateUrl)}">
          <div class="product-thumb">
            <img 
              src="${escapeHtml(item.image || DEFAULT_SHOPEE_IMG)}" 
              alt="${escapeHtml(item.title)}" 
              loading="lazy"
              onerror="this.onerror=null; this.src='${DEFAULT_SHOPEE_IMG}';"
            >
          </div>
          <div class="product-details">
            <h4 class="product-name" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</h4>
            <div class="product-bottom">
              <span class="product-price">${escapeHtml(item.price)}</span>
              <button type="button" class="btn-buy">Mua ngay ↗</button>
            </div>
          </div>
        </div>
      `
    )
    .join('');

  if (affiliateShowMoreWrap && btnShowMoreAffiliates) {
    const remaining = filtered.length - visibleItems.length;
    if (remaining > 0) {
      btnShowMoreAffiliates.textContent = `Xem thêm ${remaining} sản phẩm khác ↓`;
      affiliateShowMoreWrap.classList.remove('hidden');
    } else {
      affiliateShowMoreWrap.classList.add('hidden');
    }
  }
}

affiliateGrid.addEventListener('click', (e) => {
  const card = e.target.closest('.product-card');
  if (!card) return;
  const id = card.getAttribute('data-id');
  const url = card.getAttribute('data-url');
  if (id && url) {
    fetch(`/api/affiliates/${encodeURIComponent(id)}/click`, { method: 'POST' }).catch(() => {});
    window.open(url, '_blank', 'noopener,noreferrer');
  }
});

if (affiliateSearchInput) {
  affiliateSearchInput.addEventListener('input', renderAffiliateGrid);
}

if (btnShowMoreAffiliates) {
  btnShowMoreAffiliates.addEventListener('click', () => {
    showAllAffiliates = true;
    renderAffiliateGrid();
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

loadAffiliateProducts();

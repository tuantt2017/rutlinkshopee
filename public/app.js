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

// Cập nhật tiền tố domain trên giao diện
domainPrefix.textContent = `${window.location.host}/`;

let lastFetchedUrl = '';

// Hàm lấy thông tin sản phẩm rút gọn
async function fetchPreview() {
  const url = originalUrlInput.value.trim();
  if (!url || url === lastFetchedUrl) return;

  lastFetchedUrl = url;
  btnPreview.disabled = true;
  btnPreview.querySelector('.btn-text').textContent = 'Đang tải...';

  // Hủy request sau 6 giây nếu quá tải
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch('/api/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    
    const data = await res.json();

    if (data.title || data.image) {
      applyPreview(data.title, data.image, data.description);
      previewCard.classList.remove('hidden');
    } else {
      applyPreview('Sản phẩm Shopee', '', 'Xem ngay trên Shopee');
      previewCard.classList.remove('hidden');
      editFields.classList.remove('hidden');
    }
  } catch (err) {
    console.warn('Không tải được tin:', err.message);
    applyPreview('Sản phẩm Shopee', '', 'Xem ngay trên Shopee');
    previewCard.classList.remove('hidden');
  } finally {
    clearTimeout(timeoutId);
    btnPreview.disabled = false;
    btnPreview.querySelector('.btn-text').textContent = 'Lấy tin';
  }
}

btnPreview.addEventListener('click', fetchPreview);

originalUrlInput.addEventListener('paste', () => {
  setTimeout(fetchPreview, 250);
});

btnEditToggle.addEventListener('click', () => {
  editFields.classList.toggle('hidden');
  btnEditToggle.textContent = editFields.classList.contains('hidden') ? 'Chỉnh sửa' : 'Ẩn sửa';
});

editTitle.addEventListener('input', () => { previewTitle.textContent = editTitle.value || 'Tên sản phẩm'; });
editImage.addEventListener('input', () => { previewImg.src = editImage.value; });
editDesc.addEventListener('input', () => { previewDesc.textContent = editDesc.value || 'Mô tả sản phẩm'; });

function applyPreview(title, image, desc) {
  previewTitle.textContent = title || 'Sản phẩm Shopee';
  previewImg.src = image || 'https://down-vn.img.susercontent.com/file/vn-11134207-81ztc-msdnt8tog9hm7a@aspect_t2_w1_h1_cffffff';
  previewDesc.textContent = desc || 'Xem ngay trên Shopee';

  editTitle.value = title || '';
  editImage.value = image || '';
  editDesc.value = desc || '';
}

// Bấm nút "Rút Gọn Link Ngay" (Có timeout chống treo)
btnShorten.addEventListener('click', async () => {
  const originalUrl = originalUrlInput.value.trim();
  if (!originalUrl) {
    alert('Vui lòng dán link Shopee trước khi rút gọn!');
    originalUrlInput.focus();
    return;
  }

  btnShorten.disabled = true;
  btnShorten.textContent = 'Đang tạo link...';

  const payload = {
    originalUrl,
    customCode: customCodeInput.value.trim() || undefined,
    title: editTitle.value.trim() || previewTitle.textContent || '',
    image: editImage.value.trim() || previewImg.src || '',
    description: editDesc.value.trim() || previewDesc.textContent || ''
  };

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
      alert(data.error || 'Đã có lỗi xảy ra khi tạo link!');
      return;
    }

    // Hiển thị kết quả link rút gọn
    shortenedUrlInput.value = data.shortUrl;
    btnTestLink.href = data.shortUrl;
    btnFbDebugger.href = `https://developers.facebook.com/tools/debug/?q=${encodeURIComponent(data.shortUrl)}`;
    resultBox.classList.remove('hidden');

    resultBox.scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    clearTimeout(timeoutId);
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
              src="${escapeHtml(item.image || 'https://down-vn.img.susercontent.com/file/vn-11134207-81ztc-msdnt8tog9hm7a@aspect_t2_w1_h1_cffffff')}" 
              alt="${escapeHtml(item.title)}" 
              loading="lazy"
              onerror="this.onerror=null; this.src='https://down-vn.img.susercontent.com/file/vn-11134207-81ztc-msdnt8tog9hm7a@aspect_t2_w1_h1_cffffff';"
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

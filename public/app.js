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

  try {
    const res = await fetch('/api/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });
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
    console.error(err);
    previewCard.classList.remove('hidden');
    editFields.classList.remove('hidden');
  } finally {
    btnPreview.disabled = false;
    btnPreview.querySelector('.btn-text').textContent = 'Lấy tin';
  }
}

btnPreview.addEventListener('click', fetchPreview);

originalUrlInput.addEventListener('paste', () => {
  setTimeout(fetchPreview, 200);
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
  previewImg.src = image || 'https://deo.shopeemobile.com/crm/common/favicon.ico';
  previewDesc.textContent = desc || 'Xem ngay trên Shopee';

  editTitle.value = title || '';
  editImage.value = image || '';
  editDesc.value = desc || '';
}

// Bấm nút "Rút Gọn Link Ngay"
btnShorten.addEventListener('click', async () => {
  const originalUrl = originalUrlInput.value.trim();
  if (!originalUrl) {
    alert('Vui lòng dán link Shopee trước khi rút gọn!');
    return;
  }

  btnShorten.disabled = true;
  btnShorten.textContent = 'Đang tạo link...';

  const payload = {
    originalUrl,
    customCode: customCodeInput.value.trim() || undefined,
    title: editTitle.value.trim() || (previewCard.classList.contains('hidden') ? '' : previewTitle.textContent),
    image: editImage.value.trim() || (previewCard.classList.contains('hidden') ? '' : previewImg.src),
    description: editDesc.value.trim() || (previewCard.classList.contains('hidden') ? '' : previewDesc.textContent)
  };

  try {
    const res = await fetch('/api/shorten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();

    if (!res.ok) {
      alert(data.error || 'Đã có lỗi xảy ra khi tạo link!');
      return;
    }

    shortenedUrlInput.value = data.shortUrl;
    btnTestLink.href = data.shortUrl;
    btnFbDebugger.href = `https://developers.facebook.com/tools/debug/?q=${encodeURIComponent(data.shortUrl)}`;
    resultBox.classList.remove('hidden');

    resultBox.scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    alert('Lỗi kết nối tới máy chủ: ' + err.message);
  } finally {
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

async function loadAffiliateProducts() {
  try {
    const res = await fetch('/api/affiliates');
    const data = await res.json();

    if (data.success && data.items && data.items.length > 0) {
      affiliateGrid.innerHTML = data.items.map(item => `
        <div class="product-card" onclick="handleAffiliateClick('${item.id}', '${item.affiliateUrl}')">
          <div class="product-thumb">
            <img 
              src="${item.image || 'https://deo.shopeemobile.com/crm/common/favicon.ico'}" 
              alt="${escapeHtml(item.title)}" 
              loading="lazy"
              onerror="this.onerror=null; this.src='https://deo.shopeemobile.com/crm/common/favicon.ico';"
            >
          </div>
          <div class="product-details">
            <h4 class="product-name" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</h4>
            <div class="product-bottom">
              <span class="product-price">${escapeHtml(item.price)}</span>
              <button class="btn-buy">Mua ngay ↗</button>
            </div>
          </div>
        </div>
      `).join('');

      affiliateSection.classList.remove('hidden');
    } else {
      affiliateSection.classList.add('hidden');
    }
  } catch (err) {
    console.warn('Không thể tải sản phẩm tiếp thị:', err);
  }
}

// Click vào sản phẩm tiếp thị
window.handleAffiliateClick = function(id, url) {
  // Ghi nhận click ngầm
  fetch(`/api/affiliates/${id}/click`, { method: 'POST' }).catch(() => {});
  // Mở link Shopee trong tab mới
  window.open(url, '_blank', 'noopener,noreferrer');
};

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Tự động tải sản phẩm khi vừa vào trang
loadAffiliateProducts();

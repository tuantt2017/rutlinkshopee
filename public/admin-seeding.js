(function () {
  const state = {
    templates: [],
    history: [],
    groups: [],
    rotatedLinks: [],
    rotationIndex: 0,
    lastCopiedAt: null,
    cooldownTimerId: null
  };

  function getSecret() {
    return localStorage.getItem('admin_secret') || '';
  }

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function normalizePostUrl(rawUrl = '') {
    try {
      const parsed = new URL(rawUrl.trim());
      ['__cft__[0]', '__tn__', 'fbclid', 'mibextid', 'ref', 'fs'].forEach(p =>
        parsed.searchParams.delete(p)
      );
      const clean = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
      const qs = parsed.searchParams.toString();
      return qs ? `${clean}?${qs}` : clean;
    } catch (e) {
      return (rawUrl || '').trim().replace(/\/+$/, '');
    }
  }

  // Giải mã Spintax dạng {a|b|c} (hỗ trợ cả lồng nhau)
  function spinText(template) {
    let result = String(template || '');
    const regex = /\{([^{}]+)\}/g;
    let guard = 0;
    while (regex.test(result) && guard < 10) {
      result = result.replace(regex, (_, options) => {
        const parts = options.split('|');
        return parts[Math.floor(Math.random() * parts.length)];
      });
      guard++;
    }
    return result;
  }

  async function apiRequest(url, options = {}) {
    const secret = getSecret();
    const sep = url.includes('?') ? '&' : '?';
    const res = await fetch(`${url}${sep}secret=${encodeURIComponent(secret)}`, options);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Lỗi thao tác máy chủ');
    }
    return data;
  }

  // ================= KHỞI TẠO & TẢI DỮ LIỆU =================

  window.initSeedingModule = async function () {
    bindEventsOnce();
    window.refreshSeedingQuickSelect();
    await loadSeedingData();
  };

  let eventsBound = false;
  function bindEventsOnce() {
    if (eventsBound) return;
    eventsBound = true;

    // 1. PA 2: Mở tìm kiếm Facebook / Google
    document.getElementById('btnSearchFbRecent').addEventListener('click', () => openSearch('fb_recent'));
    document.getElementById('btnSearchFbAskLink').addEventListener('click', () => openSearch('fb_ask'));
    document.getElementById('btnSearchGoogleDork').addEventListener('click', () => openSearch('google'));

    // Quản lý Group Vàng
    document.getElementById('btnToggleGroups').addEventListener('click', () => {
      document.getElementById('groupsManagerBox').classList.toggle('hidden');
    });
    document.getElementById('btnAddGroup').addEventListener('click', handleAddGroup);

    // 2. Xoay vòng link
    document.getElementById('rotQuickSelect').addEventListener('change', handleQuickSelectChange);
    document.getElementById('btnRotateLinks').addEventListener('click', handleRotateLinks);

    // 3. Mẫu bình luận & Spintax
    document.getElementById('btnToggleNewTemplate').addEventListener('click', () => {
      document.getElementById('newTemplateBox').classList.toggle('hidden');
    });
    document.getElementById('btnSaveTemplate').addEventListener('click', handleSaveTemplate);
    document.getElementById('btnDeleteTemplate').addEventListener('click', handleDeleteTemplate);
    document.getElementById('btnSpinAndCopy').addEventListener('click', handleSpinAndCopy);

    // 4. Lịch sử & Chống trùng lặp
    const histPostUrl = document.getElementById('histPostUrl');
    histPostUrl.addEventListener('input', checkDuplicatePost);
    histPostUrl.addEventListener('paste', () => setTimeout(checkDuplicatePost, 100));

    document.getElementById('btnSaveHistoryCommented').addEventListener('click', () => handleSaveHistory('commented'));
    document.getElementById('btnSaveHistorySkipped').addEventListener('click', () => handleSaveHistory('skipped'));
    document.getElementById('histFilterInput').addEventListener('input', renderHistoryTable);
  }

  async function loadSeedingData() {
    try {
      const data = await apiRequest('/api/admin/seeding');
      state.templates = data.templates || [];
      state.history = data.history || [];
      state.groups = data.groups || [];

      document.getElementById('seedTodayCount').textContent = data.todayCount || 0;
      document.getElementById('countSeeding').textContent = state.history.length;

      renderGroups();
      renderTemplates();
      renderHistoryTable();
      checkDuplicatePost();
    } catch (err) {
      console.error('Lỗi tải dữ liệu Seeding:', err);
    }
  }

  // ================= BƯỚC 1: TÌM KIẾM BÀI HỎI MUA (PA 2) =================

  function openSearch(mode) {
    const keyword = document.getElementById('seedKeyword').value.trim();
    if (!keyword) {
      alert('Vui lòng nhập từ khóa sản phẩm muốn săn khách!');
      document.getElementById('seedKeyword').focus();
      return;
    }

    const intent = document.getElementById('seedIntent').value;
    const selectedGroupId = document.getElementById('seedGroupSelect').value;

    let targetUrl = '';
    if (mode === 'google') {
      const intentPart =
        intent === 'buy'
          ? '("xin link" OR "mua ở đâu" OR "chỗ nào bán" OR "ai bán")'
          : intent === 'review'
            ? '("review" OR "nên mua" OR "tư vấn" OR "có ai dùng")'
            : '("xin link" OR "mua ở đâu" OR "tư vấn" OR "review")';
      const siteScope = selectedGroupId
        ? `site:facebook.com/groups/${selectedGroupId}`
        : 'site:facebook.com/groups';
      const query = `${siteScope} "${keyword}" ${intentPart} -ib -zalo -sỉ`;
      targetUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    } else {
      const extra =
        mode === 'fb_ask'
          ? ' xin link'
          : intent === 'buy'
            ? ' mua ở đâu'
            : intent === 'review'
              ? ' review'
              : '';
      const q = `${keyword}${extra}`.trim();
      if (selectedGroupId) {
        targetUrl = `https://www.facebook.com/groups/${encodeURIComponent(selectedGroupId)}/search/?q=${encodeURIComponent(q)}`;
      } else {
        targetUrl = `https://www.facebook.com/search/posts/?q=${encodeURIComponent(q)}`;
      }
    }

    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }

  function renderGroups() {
    document.getElementById('countGroups').textContent = state.groups.length;
    const selectEl = document.getElementById('seedGroupSelect');
    const currentVal = selectEl.value;
    selectEl.innerHTML =
      '<option value="">Toàn bộ Facebook</option>' +
      state.groups
        .map(g => {
          const val = g.groupId || '';
          return `<option value="${escapeHtml(val)}">📌 ${escapeHtml(g.name)}</option>`;
        })
        .join('');
    selectEl.value = currentVal;

    const listEl = document.getElementById('groupsList');
    if (state.groups.length === 0) {
      listEl.innerHTML = '<small class="hint">Chưa lưu Group nào. Hãy dán link Group hay có khách hỏi mua để tìm nhanh hơn.</small>';
      return;
    }

    listEl.innerHTML = state.groups
      .map(
        g => `
        <span class="group-pill">
          <a href="${escapeHtml(g.groupUrl)}" target="_blank" rel="noopener">${escapeHtml(g.name)}</a>
          <button type="button" onclick="window.__deleteTargetGroup('${g.id}')" title="Xóa Group">×</button>
        </span>
      `
      )
      .join('');
  }

  async function handleAddGroup() {
    const name = document.getElementById('newGroupName').value.trim();
    const groupUrl = document.getElementById('newGroupUrl').value.trim();
    if (!groupUrl) {
      return alert('Vui lòng dán link Group Facebook!');
    }
    try {
      await apiRequest('/api/admin/seeding/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, groupUrl })
      });
      document.getElementById('newGroupName').value = '';
      document.getElementById('newGroupUrl').value = '';
      await loadSeedingData();
    } catch (err) {
      alert(err.message);
    }
  }

  window.__deleteTargetGroup = async function (id) {
    if (!confirm('Xóa Group này khỏi danh sách?')) return;
    try {
      await apiRequest(`/api/admin/seeding/groups/${id}`, { method: 'DELETE' });
      await loadSeedingData();
    } catch (err) {
      alert(err.message);
    }
  };

  // ================= BƯỚC 2: XOAY VÒNG MÃ LINK RÚT GỌN =================

  window.refreshSeedingQuickSelect = function () {
    const selectEl = document.getElementById('rotQuickSelect');
    if (!selectEl) return;

    const affiliates = window.__adminCachedAffiliates || [];
    const links = window.__adminCachedLinks || [];

    let html = '<option value="">-- Hoặc dán link mới bên dưới --</option>';

    if (affiliates.length > 0) {
      html += '<optgroup label="🛍️ Sản phẩm tiếp thị trang chủ">';
      affiliates.forEach((item, idx) => {
        html += `<option value="aff:${idx}">${escapeHtml(item.title.slice(0, 55))} (${escapeHtml(item.price)})</option>`;
      });
      html += '</optgroup>';
    }

    if (links.length > 0) {
      html += '<optgroup label="🔗 Link đã rút gọn gần đây">';
      links.slice(0, 20).forEach((link, idx) => {
        html += `<option value="lnk:${idx}">[${escapeHtml(link.code)}] ${escapeHtml((link.title || link.originalUrl).slice(0, 50))}</option>`;
      });
      html += '</optgroup>';
    }

    selectEl.innerHTML = html;
  };

  function handleQuickSelectChange(e) {
    const val = e.target.value;
    if (!val) return;
    const [kind, idxStr] = val.split(':');
    const idx = parseInt(idxStr, 10);

    if (kind === 'aff') {
      const item = (window.__adminCachedAffiliates || [])[idx];
      if (!item) return;
      document.getElementById('rotOriginalUrl').value = item.affiliateUrl || '';
      document.getElementById('spinProduct').value = item.title ? item.title.split(',')[0].slice(0, 45) : 'mẫu này';
      if (item.price) document.getElementById('spinPrice').value = item.price;
    } else if (kind === 'lnk') {
      const link = (window.__adminCachedLinks || [])[idx];
      if (!link) return;
      document.getElementById('rotOriginalUrl').value = link.originalUrl || '';
      if (link.title) {
        document.getElementById('spinProduct').value = link.title.split(',')[0].slice(0, 45);
      }
      // Đưa luôn link sẵn có vào dàn xoay vòng để có thể dùng ngay
      const shortUrl = `${window.location.origin}/${link.code}`;
      if (!state.rotatedLinks.some(l => l.code === link.code)) {
        state.rotatedLinks.unshift({ code: link.code, shortUrl, title: link.title });
        state.rotationIndex = 0;
        renderRotatedLinks();
      }
    }
  }

  async function handleRotateLinks() {
    const originalUrl = document.getElementById('rotOriginalUrl').value.trim();
    const prefix = document.getElementById('rotPrefix').value.trim();
    const count = document.getElementById('rotCount').value;

    if (!originalUrl) {
      return alert('Vui lòng chọn sản phẩm hoặc dán link Shopee gốc vào trước!');
    }

    const btn = document.getElementById('btnRotateLinks');
    btn.disabled = true;
    btn.textContent = 'Đang tạo dàn link...';

    try {
      const data = await apiRequest('/api/admin/rotate-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ originalUrl, prefix, count })
      });
      state.rotatedLinks = data.links || [];
      state.rotationIndex = 0;
      renderRotatedLinks();

      if (typeof window.reloadAdminLinksOnly === 'function') {
        window.reloadAdminLinksOnly();
      }
      window.refreshSeedingQuickSelect();
    } catch (err) {
      alert('Lỗi tạo link xoay vòng: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '🔄 Tạo Dàn Link Xoay Vòng';
    }
  }

  function renderRotatedLinks() {
    const box = document.getElementById('rotatedLinksBox');
    const list = document.getElementById('rotatedLinksList');

    if (state.rotatedLinks.length === 0) {
      box.classList.add('hidden');
      return;
    }

    box.classList.remove('hidden');
    list.innerHTML = state.rotatedLinks
      .map((item, idx) => {
        const activeClass = idx === state.rotationIndex ? 'active' : '';
        return `
          <button type="button" class="rotated-pill ${activeClass}" onclick="window.__selectRotationIndex(${idx})" title="Bấm để chọn link này cho lượt Copy kế tiếp">
            ${idx === state.rotationIndex ? '▶ ' : ''}${escapeHtml(item.shortUrl)}
          </button>
        `;
      })
      .join('');
  }

  window.__selectRotationIndex = function (idx) {
    state.rotationIndex = idx;
    renderRotatedLinks();
  };

  function getCurrentAndAdvanceLink() {
    if (state.rotatedLinks.length === 0) {
      const fallbackUrl = document.getElementById('rotOriginalUrl').value.trim();
      return { code: '', shortUrl: fallbackUrl };
    }
    const current = state.rotatedLinks[state.rotationIndex % state.rotatedLinks.length];
    state.rotationIndex = (state.rotationIndex + 1) % state.rotatedLinks.length;
    renderRotatedLinks();
    return current;
  }

  // ================= BƯỚC 3: KHO MẪU SPINTAX & COPY =================

  function renderTemplates() {
    const selectEl = document.getElementById('spinTemplateSelect');
    const current = selectEl.value;
    selectEl.innerHTML =
      '<option value="random">🎲 Ngẫu nhiên tất cả mẫu (' + state.templates.length + ' mẫu)</option>' +
      state.templates
        .map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`)
        .join('');
    if (current && (current === 'random' || state.templates.some(t => t.id === current))) {
      selectEl.value = current;
    }
  }

  async function handleSaveTemplate() {
    const name = document.getElementById('newTplName').value.trim();
    const content = document.getElementById('newTplContent').value.trim();
    if (!content) {
      return alert('Vui lòng nhập nội dung mẫu bình luận!');
    }
    try {
      await apiRequest('/api/admin/seeding/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, content })
      });
      document.getElementById('newTplName').value = '';
      document.getElementById('newTplContent').value = '';
      document.getElementById('newTemplateBox').classList.add('hidden');
      await loadSeedingData();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeleteTemplate() {
    const id = document.getElementById('spinTemplateSelect').value;
    if (id === 'random') {
      return alert('Hãy chọn 1 mẫu cụ thể trong danh sách để xóa!');
    }
    if (!confirm('Xóa mẫu bình luận này?')) return;
    try {
      await apiRequest(`/api/admin/seeding/templates/${id}`, { method: 'DELETE' });
      await loadSeedingData();
    } catch (err) {
      alert(err.message);
    }
  }

  let lastUsedLinkObj = { code: '', shortUrl: '' };

  async function handleSpinAndCopy() {
    if (state.templates.length === 0) {
      return alert('Chưa có mẫu bình luận nào!');
    }

    const linkObj = getCurrentAndAdvanceLink();
    if (!linkObj.shortUrl) {
      return alert('Bạn hãy chọn/tạo link ở Bước 2 hoặc dán link Shopee vào ô Link Shopee Affiliate gốc!');
    }
    lastUsedLinkObj = linkObj;

    const selectedId = document.getElementById('spinTemplateSelect').value;
    const tpl =
      selectedId === 'random'
        ? state.templates[Math.floor(Math.random() * state.templates.length)]
        : state.templates.find(t => t.id === selectedId) || state.templates[0];

    const product = document.getElementById('spinProduct').value.trim() || 'mẫu này';
    const price = document.getElementById('spinPrice').value.trim() || 'giá tốt';

    // Trộn spintax trước rồi thay biến để tránh lỗi dấu ngoặc nếu tên SP có ký tự lạ
    let text = spinText(tpl.content);
    text = text
      .replace(/\{product\}/gi, product)
      .replace(/\{price\}/gi, price)
      .replace(/\{link\}/gi, linkObj.shortUrl);

    const outputEl = document.getElementById('spinPreviewOutput');
    outputEl.value = text;

    try {
      await navigator.clipboard.writeText(text);
      const btn = document.getElementById('btnSpinAndCopy');
      btn.textContent = `✓ Đã Copy (${linkObj.code || 'Link'}) - Dán vào Facebook ngay!`;
      setTimeout(() => {
        btn.textContent = '🎲 Trộn Câu Mới & Copy Ngay';
      }, 2500);
    } catch (e) {
      outputEl.select();
    }

    startCooldownTimer();
  }

  function startCooldownTimer() {
    state.lastCopiedAt = Date.now();
    if (state.cooldownTimerId) clearInterval(state.cooldownTimerId);

    const timerEl = document.getElementById('seedCooldownTimer');
    const update = () => {
      const secs = Math.floor((Date.now() - state.lastCopiedAt) / 1000);
      if (secs < 120) {
        timerEl.textContent = `${secs}s (Nên đợi đủ 2 phút)`;
        timerEl.style.color = '#d97706';
      } else {
        const mins = Math.floor(secs / 60);
        timerEl.textContent = `${mins} phút (An toàn để comment)`;
        timerEl.style.color = '#16a34a';
      }
    };
    update();
    state.cooldownTimerId = setInterval(update, 1000);
  }

  // ================= BƯỚC 4: LƯU LỊCH SỬ & CHỐNG TRÙNG LẶP =================

  function checkDuplicatePost() {
    const rawUrl = document.getElementById('histPostUrl').value.trim();
    const warnEl = document.getElementById('duplicateWarning');
    if (!rawUrl) {
      warnEl.classList.add('hidden');
      return;
    }

    const clean = normalizePostUrl(rawUrl);
    const found = state.history.find(h => (h.normalizedUrl || normalizePostUrl(h.postUrl)) === clean);

    if (found) {
      const dateStr = new Date(found.createdAt).toLocaleString('vi-VN');
      const statusLabel = found.status === 'skipped' ? 'đánh dấu bỏ qua' : 'đã bình luận';
      warnEl.innerHTML = `⚠️ <strong>Cảnh báo trùng bài:</strong> Bạn đã <b>${statusLabel}</b> bài viết này lúc ${escapeHtml(dateStr)} ${
        found.shortUrl ? `(Link: <code>${escapeHtml(found.shortUrl)}</code>)` : ''
      }. Tránh comment lại để không bị khóa nick!`;
      warnEl.classList.remove('hidden');
    } else {
      warnEl.classList.add('hidden');
    }
  }

  async function handleSaveHistory(status) {
    const postUrl = document.getElementById('histPostUrl').value.trim();
    if (!postUrl) {
      return alert('Vui lòng dán link bài viết Facebook!');
    }

    const note = document.getElementById('histNote').value.trim();
    const keyword = document.getElementById('seedKeyword').value.trim();
    const commentText = document.getElementById('spinPreviewOutput').value.trim();

    try {
      const res = await apiRequest('/api/admin/seeding/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postUrl,
          note,
          keyword,
          shortCode: lastUsedLinkObj.code || '',
          shortUrl: lastUsedLinkObj.shortUrl || '',
          commentText,
          status
        })
      });

      document.getElementById('histPostUrl').value = '';
      document.getElementById('histNote').value = '';
      document.getElementById('duplicateWarning').classList.add('hidden');

      if (res.updatedExisting) {
        alert('Đã cập nhật lại trạng thái bài viết trong lịch sử!');
      }
      await loadSeedingData();
    } catch (err) {
      alert(err.message);
    }
  }

  function renderHistoryTable() {
    const filter = (document.getElementById('histFilterInput').value || '').trim().toLowerCase();
    const filtered = state.history.filter(h => {
      if (!filter) return true;
      return (
        (h.postUrl || '').toLowerCase().includes(filter) ||
        (h.keyword || '').toLowerCase().includes(filter) ||
        (h.note || '').toLowerCase().includes(filter) ||
        (h.shortUrl || '').toLowerCase().includes(filter)
      );
    });

    document.getElementById('totalHistory').textContent = state.history.length;
    const tbody = document.getElementById('seedingHistoryBody');

    if (filtered.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="7" style="text-align:center; padding: 28px; color: #888;">Chưa có lịch sử seeding nào khớp với bộ lọc.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map(h => {
        const timeStr = new Date(h.createdAt).toLocaleString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          day: '2-digit',
          month: '2-digit'
        });
        const isSkipped = h.status === 'skipped';
        const badge = isSkipped
          ? '<span class="status-badge status-skipped">Bỏ qua</span>'
          : '<span class="status-badge status-commented">Đã comment</span>';
        const nextStatus = isSkipped ? 'commented' : 'skipped';
        const toggleLabel = isSkipped ? 'Đánh dấu đã cmt' : 'Bỏ qua';

        return `
          <tr>
            <td>${badge}</td>
            <td>
              <a href="${escapeHtml(h.postUrl)}" target="_blank" rel="noopener" class="orig-link" title="${escapeHtml(h.postUrl)}">
                ${escapeHtml(h.postUrl.length > 42 ? h.postUrl.slice(0, 42) + '...' : h.postUrl)} ↗
              </a>
            </td>
            <td><small>${escapeHtml(h.keyword || '-')}</small></td>
            <td>
              ${
                h.shortUrl
                  ? `<a href="${escapeHtml(h.shortUrl)}" target="_blank" class="short-link-href">${escapeHtml(h.shortUrl)}</a>`
                  : '<small style="color:#999">-</small>'
              }
            </td>
            <td>
              <div class="product-title-cell" title="${escapeHtml(h.note || h.commentText)}">${escapeHtml(h.note || '-')}</div>
              <small class="product-desc-cell" title="${escapeHtml(h.commentText)}">${escapeHtml(h.commentText || '')}</small>
            </td>
            <td><small>${timeStr}</small></td>
            <td style="text-align: center; white-space: nowrap;">
              <button type="button" class="btn-secondary btn-sm" style="padding: 4px 8px; font-size: 0.75rem;" onclick="window.__toggleHistoryStatus('${h.id}', '${nextStatus}')">${toggleLabel}</button>
              <button type="button" class="btn-delete" style="padding: 4px 8px; font-size: 0.75rem;" onclick="window.__deleteHistory('${h.id}')">Xóa</button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  window.__toggleHistoryStatus = async function (id, status) {
    try {
      await apiRequest(`/api/admin/seeding/history/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      await loadSeedingData();
    } catch (err) {
      alert(err.message);
    }
  };

  window.__deleteHistory = async function (id) {
    if (!confirm('Xóa dòng lịch sử này?')) return;
    try {
      await apiRequest(`/api/admin/seeding/history/${id}`, { method: 'DELETE' });
      await loadSeedingData();
    } catch (err) {
      alert(err.message);
    }
  };
})();

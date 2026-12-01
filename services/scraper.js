const axios = require('axios');
const cheerio = require('cheerio');

const DEFAULT_SHOPEE_IMAGE = '/images/shopee-default.png';

/**
 * Thử trích xuất tên sản phẩm từ slug URL của Shopee (VD: /Ao-Thun-Nam-i.123.456 -> Ao Thun Nam)
 */
function extractTitleFromShopeeSlug(urlStr = '') {
  try {
    const parsed = new URL(urlStr);
    const pathname = decodeURIComponent(parsed.pathname || '');
    const match = pathname.match(/^\/(.+?)-i\.\d+\.\d+/);
    if (match && match[1]) {
      const cleaned = match[1].replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (cleaned.length >= 4) {
        return cleaned;
      }
    }
  } catch (e) {}
  return '';
}

/**
 * Trích xuất tiêu đề, ảnh và mô tả từ link Shopee hoặc bất kỳ trang web nào
 * Đảm bảo timeout nhanh để không làm treo server trên môi trường cloud
 */
async function extractMetadata(targetUrl) {
  const fallback = {
    success: false,
    finalUrl: targetUrl,
    title: 'Sản phẩm chính hãng trên Shopee',
    image: DEFAULT_SHOPEE_IMAGE,
    description: 'Ưu đãi giá tốt, miễn phí vận chuyển. Xem chi tiết ngay trên Shopee!'
  };

  try {
    let url = (targetUrl || '').trim();
    if (!url) return fallback;
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    // Bước 1: Follow redirect bằng User-Agent Chrome (Timeout chặt 4000ms)
    let finalUrl = url;
    let initialHtml = '';

    try {
      const response = await axios.get(url, {
        timeout: 4000,
        maxRedirects: 5,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
          'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'
        }
      });
      finalUrl = response.request?.res?.responseUrl || response.config.url || url;
      initialHtml = response.data || '';
    } catch (fetchErr) {
      console.warn('[Scraper] Mở link ban đầu:', fetchErr.message);
    }

    const slugTitle = extractTitleFromShopeeSlug(finalUrl) || extractTitleFromShopeeSlug(url);

    // Bước 2: Tìm shopid và itemid
    let shopid = null;
    let itemid = null;

    const pattern2 = /-i\.(\d{4,15})\.(\d{6,15})/;
    const pattern1 = /\/(\d{4,15})\/(\d{6,15})/;
    const pattern3 = /product\/(\d{4,15})\/(\d{6,15})/;

    let match = finalUrl.match(pattern2) || finalUrl.match(pattern1) || finalUrl.match(pattern3);
    if (!match) {
      match = url.match(pattern2) || url.match(pattern1) || url.match(pattern3);
    }

    if (match) {
      shopid = match[1];
      itemid = match[2];
    } else {
      try {
        const parsedUrl = new URL(finalUrl);
        const qShop = parsedUrl.searchParams.get('shopid') || parsedUrl.searchParams.get('shop_id');
        const qItem = parsedUrl.searchParams.get('itemid') || parsedUrl.searchParams.get('item_id');
        if (qShop && qItem) {
          shopid = qShop;
          itemid = qItem;
        }
      } catch (e) {}
    }

    // Bước 3: Nếu là sản phẩm Shopee, gọi universal-link (Timeout chặt 3500ms)
    if (shopid && itemid) {
      try {
        const universalUrl = `https://shopee.vn/universal-link/product/${shopid}/${itemid}`;
        const uniRes = await axios.get(universalUrl, {
          timeout: 3500,
          headers: {
            'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
            'Accept': '*/*'
          }
        });

        const $ = cheerio.load(uniRes.data);
        let title = $('meta[property="og:title"]').attr('content') || '';
        let image = $('meta[property="og:square_image"]').attr('content') ||
                    $('meta[property="og:image"]').attr('content') || '';
        let description = $('meta[property="og:description"]').attr('content') || '';

        if (title) {
          title = title.replace(/\s*\|\s*Shopee.*$/i, '').trim();
        }

        if (title || image) {
          return {
            success: true,
            finalUrl,
            title: title || slugTitle || fallback.title,
            image: image || DEFAULT_SHOPEE_IMAGE,
            description: description || fallback.description
          };
        }
      } catch (uniErr) {
        console.warn('[Scraper] universal-link Shopee:', uniErr.message);
      }
    }

    // Bước 4: Fallback quét thẻ meta từ HTML ban đầu
    if (initialHtml && typeof initialHtml === 'string') {
      const $ = cheerio.load(initialHtml);
      let title = $('meta[property="og:title"]').attr('content') ||
                  $('meta[name="twitter:title"]').attr('content') ||
                  $('title').text().trim() ||
                  '';

      let image = $('meta[property="og:image"]').attr('content') ||
                  $('meta[name="twitter:image"]').attr('content') ||
                  '';

      let description = $('meta[property="og:description"]').attr('content') ||
                        $('meta[name="twitter:description"]').attr('content') ||
                        $('meta[name="description"]').attr('content') ||
                        '';

      if (title) {
        title = title.replace(/\s*\|\s*Shopee.*$/i, '').trim();
      }

      if (title || image) {
        return {
          success: true,
          finalUrl,
          title: title || slugTitle || fallback.title,
          image: image || DEFAULT_SHOPEE_IMAGE,
          description: description || fallback.description
        };
      }
    }

    return {
      ...fallback,
      finalUrl,
      title: slugTitle || fallback.title
    };
  } catch (error) {
    console.warn(`[Scraper] Ngoại lệ:`, error.message);
    return fallback;
  }
}

module.exports = {
  DEFAULT_SHOPEE_IMAGE,
  extractMetadata
};

const axios = require('axios');
const cheerio = require('cheerio');

/**
 * Trích xuất tiêu đề, ảnh và mô tả từ link Shopee hoặc bất kỳ trang web nào
 */
async function extractMetadata(targetUrl) {
  try {
    let url = targetUrl.trim();
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    // Bước 1: Follow redirect bằng User-Agent Chrome để giải mã link s.shopee.vn / vn.shp.ee / affiliate
    let finalUrl = url;
    let initialHtml = '';

    try {
      const response = await axios.get(url, {
        timeout: 10000,
        maxRedirects: 10,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
          'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'
        }
      });
      finalUrl = response.request?.res?.responseUrl || response.config.url || url;
      initialHtml = response.data || '';
    } catch (fetchErr) {
      console.warn('[Scraper] Lỗi khi mở link ban đầu:', fetchErr.message);
    }

    // Bước 2: Kiểm tra xem có phải link Shopee không để trích xuất shopid & itemid
    let shopid = null;
    let itemid = null;

    // Các định dạng Shopee URL:
    // Dạng 1: -i.543163049.54616807513
    // Dạng 2: /opaanlp/543163049/54616807513 hoặc /543163049/54616807513
    // Dạng 3: product/543163049/54616807513
    // Dạng 4: query param itemid=...&shopid=...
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
      // Tìm trong query string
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

    // Bước 3: Nếu là sản phẩm Shopee, gọi qua universal-link với Facebook bot User-Agent
    if (shopid && itemid) {
      try {
        const universalUrl = `https://shopee.vn/universal-link/product/${shopid}/${itemid}`;
        const uniRes = await axios.get(universalUrl, {
          timeout: 8000,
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
            title: title || 'Sản phẩm trên Shopee',
            image: image || '',
            description: description || 'Xem ngay trên Shopee với giá ưu đãi'
          };
        }
      } catch (uniErr) {
        console.warn('[Scraper] Lỗi universal-link Shopee:', uniErr.message);
      }
    }

    // Bước 4: Fallback cho các trang web khác hoặc nếu universal-link không lấy được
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

    return {
      success: true,
      finalUrl,
      title: title || 'Sản phẩm Shopee',
      image: image || '',
      description: description || 'Xem chi tiết sản phẩm trên Shopee'
    };
  } catch (error) {
    console.warn(`[Scraper] Lỗi ngoại lệ:`, error.message);
    return {
      success: false,
      finalUrl: targetUrl,
      title: 'Sản phẩm Shopee',
      image: '',
      description: 'Xem ngay sản phẩm chính hãng trên Shopee'
    };
  }
}

module.exports = {
  extractMetadata
};

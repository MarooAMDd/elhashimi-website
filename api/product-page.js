'use strict';

/*
 * Server-rendered product page.
 *
 * The catalog lives in Firebase and the storefront paints it with JavaScript.
 * Googlebot does execute JavaScript, but it often indexes the first HTML
 * response only. This function returns the same product.html shell with the
 * real product name, description, price, image and Product structured data
 * already inside the HTML, so the page is indexable without JavaScript.
 *
 * URL: /product/<key>  (rewritten by vercel.json)
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const SITE = 'https://elhashimi.vercel.app';
const DB = 'https://elhashimi-40b8c-default-rtdb.firebaseio.com/store_state/';
const SOURCE = DB + 'app_admin_products/value.json';
const VARIANTS_SOURCE = DB + 'app_admin_variants/value.json';
const SHOP_URL = SITE + '/shop.html';
const LOGO = SITE + '/assets/images/logo/logo-og.png';

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: {
        'User-Agent': 'ElHashimi-ProductPage/1.0',
        'Accept': 'application/json'
      },
      timeout: 8000
    }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error('Firebase status ' + response.statusCode));
        return;
      }
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve(body));
    });
    request.on('timeout', () => request.destroy(new Error('Firebase timeout')));
    request.on('error', reject);
  });
}

function deepParse(value) {
  let current = value;
  for (let index = 0; index < 5 && typeof current === 'string'; index += 1) {
    try { current = JSON.parse(current); } catch (error) { break; }
  }
  return current;
}

// Same short fingerprint as app.js and api/store-snapshot.js: the image URL
// changes whenever the stored photo changes, and the &s=2 cache generation
// keeps old poisoned cache entries from being reused.
function imageVer(raw) {
  const s = String(raw || '');
  let h = 5381;
  for (let i = 0; i < s.length; i += 997) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
  for (let j = Math.max(0, s.length - 64); j < s.length; j++) { h = ((h << 5) + h + s.charCodeAt(j)) | 0; }
  h = ((h << 5) + h + s.length) | 0;
  return (h >>> 0).toString(36);
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function attr(value) {
  return esc(value).replace(/\n/g, ' ');
}

function clean(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function shorten(value, max) {
  const text = clean(value);
  if (text.length <= max) { return text; }
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[،,.;؛:\-\s]+$/, '') + '…';
}

/*
 * Safe renderer for the product full description (plain text conventions).
 * Mirror of assets/js/product-description.js — keep both in sync.
 * All text is escaped; only paragraph/heading/list tags are ever emitted.
 */
function descriptionBlocks(text) {
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = null;
  let list = null;
  const closePara = () => { if (para) { blocks.push(para); para = null; } };
  const closeList = () => { if (list) { blocks.push(list); list = null; } };
  const closeAll = () => { closePara(); closeList(); };
  lines.forEach((raw) => {
    const trimmed = raw.replace(/[ \t]+$/, '').trim();
    if (!trimmed) { closeAll(); return; }
    const heading = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
    if (heading) {
      closeAll();
      blocks.push({ type: 'h', level: heading[1].length <= 2 ? 3 : 4, text: heading[2] });
      return;
    }
    const bullet = /^[-*•·]\s+(.+)$/.exec(trimmed);
    if (bullet) {
      closePara();
      if (!list || list.type !== 'ul') { closeList(); list = { type: 'ul', items: [] }; }
      list.items.push(bullet[1]);
      return;
    }
    const numbered = /^(?:\d+|[٠-٩]+)[.)]\s+(.+)$/.exec(trimmed);
    if (numbered) {
      closePara();
      if (!list || list.type !== 'ol') { closeList(); list = { type: 'ol', items: [] }; }
      list.items.push(numbered[1]);
      return;
    }
    if (trimmed.length <= 80 && /[:：]$/.test(trimmed)) {
      closeAll();
      blocks.push({ type: 'h', level: 3, text: trimmed });
      return;
    }
    closeList();
    if (!para) { para = { type: 'p', lines: [] }; }
    para.lines.push(trimmed);
  });
  closeAll();
  return blocks;
}

function inlineDescription(value) {
  return String(value).split(/(\*\*[^*]+\*\*|__[^_]+__)/g).map((part) => {
    if (!part) { return ''; }
    const bold = /^(\*\*|__)([\s\S]+)\1$/.exec(part);
    return bold ? '<strong>' + esc(bold[2]) + '</strong>' : esc(part);
  }).join('');
}

function descriptionHtml(text) {
  return descriptionBlocks(text).map((block) => {
    if (block.type === 'p') { return '<p>' + block.lines.map(inlineDescription).join('<br>') + '</p>'; }
    if (block.type === 'h') { return '<h' + block.level + '>' + inlineDescription(block.text) + '</h' + block.level + '>'; }
    return '<' + block.type + '>' + block.items.map((item) => '<li>' + inlineDescription(item) + '</li>').join('') + '</' + block.type + '>';
  }).join('');
}

function loadTemplate() {
  const candidates = [
    path.join(process.cwd(), 'product.html'),
    path.join(__dirname, 'product.html'),
    path.join(__dirname, '..', 'product.html')
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) { return fs.readFileSync(file, 'utf8'); }
    } catch (error) { /* try the next location */ }
  }
  return null;
}

function imageUrl(product, key) {
  const raw = String(product.image || product.imageUrl || '').trim();
  if (!raw) { return LOGO; }
  if (/^data:/i.test(raw)) {
    return SITE + '/api/product-image?key=' + encodeURIComponent(key) + '&v=' + imageVer(raw) + '&s=2';
  }
  if (/^https?:\/\//i.test(raw)) { return raw; }
  if (/^\/\//.test(raw)) { return 'https:' + raw; }
  // idb:/backend uploads cannot be resolved to a public file; use the brand
  // image instead of emitting a broken URL to social crawlers.
  if (/^(?:idb:|(?:\.\.\/)*backend\/uploads\/)/i.test(raw)) { return LOGO; }
  return SITE + '/' + raw.replace(/^\.?\//, '');
}

function variantPrices(variants, key) {
  const list = variants && typeof variants === 'object' ? variants[key] : null;
  if (!list || typeof list !== 'object') { return []; }
  return Object.keys(list).map(function (uid) {
    const item = list[uid] || {};
    if (item.available === false) { return 0; }
    const price = Number(item.price);
    return Number.isFinite(price) && price > 0 ? price : 0;
  }).filter(function (price) { return price > 0; }).sort(function (a, b) { return a - b; });
}

function priceOf(product) {
  const value = Number(product.price);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function render(template, product, key, variants) {
  const name = clean(product.name) || 'منتج';
  const category = clean(product.category);
  const short = clean(product.short || product.description || '');
  const description = shorten(short || (name + ' من الهاشمي للعسل الجبلي، عسل طبيعي 100% مع توصيل لجميع محافظات مصر.'), 160);
  const price = priceOf(product);
  const image = imageUrl(product, key);
  const canonical = SITE + '/product/' + encodeURIComponent(key);
  const title = name + ' | الهاشمي للعسل الجبلي';
  const priceText = price ? (String(price).replace(/\.00$/, '') + ' ج.م') : '';
  const fullDescription = String(product.description || product.short || '').trim();
  const descriptionBody = descriptionHtml(fullDescription);
  const specs = product.specs && typeof product.specs === 'object' ? product.specs : null;

  let html = template;

  // Relative asset URLs must resolve from the site root because the page is
  // served at /product/<key>.
  html = html.replace(/<head([^>]*)>/i, '<head$1><base href="/">');

  html = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>' + esc(title) + '</title>');

  function setMeta(pattern, replacement) {
    if (pattern.test(html)) {
      html = html.replace(pattern, replacement);
    } else {
      html = html.replace(/<\/head>/i, replacement + '\n</head>');
    }
  }

  setMeta(/<meta name="description"[^>]*>/i, '<meta name="description" content="' + attr(description) + '">');
  setMeta(/<meta property="og:title"[^>]*>/i, '<meta property="og:title" content="' + attr(title) + '">');
  setMeta(/<meta property="og:description"[^>]*>/i, '<meta property="og:description" content="' + attr(description) + '">');
  setMeta(/<meta property="og:image"[^>]*>/i, '<meta property="og:image" content="' + attr(image) + '">');
  setMeta(/<meta property="og:url"[^>]*>/i, '<meta property="og:url" content="' + attr(canonical) + '">');
  setMeta(/<meta itemprop="name"[^>]*>/i, '<meta itemprop="name" content="' + attr(title) + '">');
  setMeta(/<meta itemprop="description"[^>]*>/i, '<meta itemprop="description" content="' + attr(description) + '">');
  setMeta(/<meta itemprop="image"[^>]*>/i, '<meta itemprop="image" content="' + attr(image) + '">');
  setMeta(/<meta name="twitter:title"[^>]*>/i, '<meta name="twitter:title" content="' + attr(title) + '">');
  setMeta(/<meta name="twitter:description"[^>]*>/i, '<meta name="twitter:description" content="' + attr(description) + '">');
  setMeta(/<meta name="twitter:image"[^>]*>/i, '<meta name="twitter:image" content="' + attr(image) + '">');
  setMeta(/<link rel="canonical"[^>]*>/i, '<link rel="canonical" href="' + attr(canonical) + '">');
  setMeta(/<meta name="robots"[^>]*>/i, '<meta name="robots" content="index,follow">');
  setMeta(/<\/head>/i, '<meta name="product-key" content="' + attr(key) + '">\n</head>');

  // Put the real product inside the static shell before any script runs.
  html = html.replace(
    /<section class="section section--tight" id="productDetail"[^>]*>/i,
    '<section class="section section--tight" id="productDetail" data-product-name="' + attr(name) +
    '" data-product-key="' + attr(key) + '" data-product-url="' + attr(canonical) +
    '" data-product-price="' + attr(price) + '" data-product-uid="' + attr(key) +
    '" data-product-image="' + attr(image) + '" data-product-custom="{}">'
  );

  html = html.replace(/<h1 class="pd-title">[\s\S]*?<\/h1>/i, '<h1 class="pd-title">' + esc(name) + '</h1>');
  html = html.replace(/<span class="product-cat"><\/span>/i, '<span class="product-cat">' + esc(category) + '</span>');
  html = html.replace(/<span id="pdBreadcrumbName">[\s\S]*?<\/span>/i, '<span id="pdBreadcrumbName">' + esc(name) + '</span>');
  html = html.replace(/<p class="pd-short"><\/p>/i, '<p class="pd-short">' + esc(short) + '</p>');
  html = html.replace(/<span class="pd-price" id="pdPrice">[\s\S]*?<\/span>/i,
    '<span class="pd-price" id="pdPrice">' + esc(priceText) + '</span>');

  html = html.replace(/(<img id="pdMainImage"[^>]*?)src="[^"]*"/i, '$1src="' + attr(image) + '"');
  html = html.replace(/(<img id="pdMainImage"[^>]*?)alt="[^"]*"/i, '$1alt="' + attr(name) + '"');
  html = html.replace(/(<img id="pdMainImage"[^>]*?)loading="[^"]*"/i, '$1loading="eager"');

  html = html.replace(/<div class="prose"><p><\/p><\/div>/i,
    '<div class="prose">' + (descriptionBody || esc(short || name)) + '</div>');

  // Map fieldKey -> Arabic label (matches admin.js defaults)
  const SPEC_LABELS = {
    source: 'المصدر',
    origin: 'بلد المنشأ',
    color: 'اللون',
    texture: 'القوام',
    taste: 'المذاق',
    shelf: 'مدة الصلاحية',
    storage: 'طريقة الحفظ',
    organic: 'عضوي'
  };
  if (specs) {
    const rows = Object.keys(specs)
      .filter((key) => clean(specs[key]))
      .map((key) => '<div class="spec-field"><label>' + esc(SPEC_LABELS[key] || key) + '</label><output>' + esc(specs[key]) + '</output></div>')
      .join('');
    if (rows) {
      html = html.replace(/<div id="pdCustomSpecs" class="is-hidden"><\/div>/i,
        '<div id="pdCustomSpecs">' + rows + '</div>');
    }
  }

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': canonical + '#product',
    name: name,
    description: clean(product.description || product.short || name),
    sku: key,
    productID: key,
    image: [image],
    url: canonical,
    brand: { '@type': 'Brand', name: 'الهاشمي للعسل الجبلي' }
  };
  if (category) { schema.category = category; }
  const packagePrices = variantPrices(variants, key);
  const lowPrice = packagePrices.length ? packagePrices[0] : price;
  const highPrice = packagePrices.length ? packagePrices[packagePrices.length - 1] : price;
  if (lowPrice > 0) {
    const availability = 'https://schema.org/InStock';
    if (highPrice > lowPrice) {
      // Several package sizes have different prices, so describe the range
      // instead of claiming one price that contradicts the visible page.
      schema.offers = {
        '@type': 'AggregateOffer',
        url: canonical,
        priceCurrency: 'EGP',
        lowPrice: lowPrice,
        highPrice: highPrice,
        offerCount: packagePrices.length,
        availability: availability,
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@id': SITE + '/#organization' },
        eligibleRegion: { '@type': 'Country', name: 'مصر' }
      };
    } else {
      schema.offers = {
        '@type': 'Offer',
        url: canonical,
        priceCurrency: 'EGP',
        price: lowPrice,
        availability: availability,
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@id': SITE + '/#organization' },
        eligibleRegion: { '@type': 'Country', name: 'مصر' }
      };
    }
  }
  const json = JSON.stringify(schema).replace(/</g, '\\u003c');
  html = html.replace(/<\/head>/i,
    '<script type="application/ld+json" id="product-jsonld">' + json + '</script>\n</head>');

  return html;
}

module.exports = async function handler(request, response) {
  const query = request.query || {};
  const key = String(query.key || query.product || '').trim();

  if (!key) {
    response.statusCode = 302;
    response.setHeader('Location', SHOP_URL);
    response.end();
    return;
  }

  let products = null;
  let variants = null;
  try {
    const results = await Promise.all([
      fetchText(SOURCE).then(deepParse, function () { return null; }),
      fetchText(VARIANTS_SOURCE).then(deepParse, function () { return null; })
    ]);
    products = results[0];
    variants = results[1];
  } catch (error) {
    products = null;
    variants = null;
  }

  const product = products && typeof products === 'object' ? products[key] : null;

  if (!product || product.hidden || !clean(product.name)) {
    response.statusCode = 302;
    response.setHeader('Location', SHOP_URL);
    response.end();
    return;
  }

  let template = loadTemplate();
  if (!template) {
    response.statusCode = 302;
    response.setHeader('Location', SHOP_URL);
    response.end();
    return;
  }

  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
  response.statusCode = 200;
  response.end(render(template, product, key, variants));
};

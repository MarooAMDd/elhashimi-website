'use strict';

/*
 * Serves the product photo stored in Firebase as a real image URL.
 * Product images are compressed JPEG data URLs inside Realtime Database;
 * social crawlers and structured-data validators need an http(s) image URL,
 * so /api/product-image?key=<key> exposes the same bytes without duplicating
 * the photo in the page HTML.
 *
 * The client appends &v=<imageVer(dataUrl)> so the URL changes whenever the
 * stored photo changes. That only works if this handler NEVER returns bytes
 * that do not match the requested version: browsers, the Vercel CDN and the
 * image optimizer cache versioned URLs for a long time (the optimizer for 30
 * days). A stale in-memory product copy served under a new v= would poison
 * all three caches with the old photo, which is exactly the "edited photo
 * does not update" bug. So a mismatching v= forces a fresh Firebase read and,
 * if the new photo is still being written, the handler answers 404 with
 * Cache-Control: no-store instead of the old bytes.
 */

const https = require('https');

const SOURCE = 'https://elhashimi-40b8c-default-rtdb.firebaseio.com/store_state/app_admin_products/value.json';

// Same short fingerprint the storefront uses (assets/js/app.js imageVer and
// api/store-snapshot.js): must stay byte-for-byte compatible.
function imageVer(raw) {
  const s = String(raw || '');
  let h = 5381;
  for (let i = 0; i < s.length; i += 997) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
  for (let j = Math.max(0, s.length - 64); j < s.length; j++) { h = ((h << 5) + h + s.charCodeAt(j)) | 0; }
  h = ((h << 5) + h + s.length) | 0;
  return (h >>> 0).toString(36);
}

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: {
        'User-Agent': 'ElHashimi-ProductImage/1.0',
        'Accept': 'application/json',
        'Cache-Control': 'no-cache'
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

// The products document is ~2 MB; keep it in memory for a minute so the many
// image requests of one page load do not each re-download it. A versioned
// request (v=...) that disagrees with this copy bypasses it.
let productsData = null;
let productsAt = 0;
let productsRequest = null;
let productsRequestAt = 0;
let productsSeq = 0;

function requestProducts() {
  const seq = ++productsSeq;
  productsRequestAt = Date.now();
  const request = fetchText(SOURCE)
    .then((text) => {
      const parsed = deepParse(text);
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length) {
        // An older, slower request must not overwrite a newer copy.
        if (seq === productsSeq) {
          productsData = parsed;
          productsAt = Date.now();
        }
        return parsed;
      }
      return productsData;
    })
    .catch(() => productsData)
    .then((data) => {
      if (productsRequest === request) { productsRequest = null; }
      return data;
    });
  productsRequest = request;
  return request;
}

async function loadProducts(force) {
  if (!force && productsData && Date.now() - productsAt <= 60 * 1000) {
    return productsData;
  }
  if (productsRequest && (!force || Date.now() - productsRequestAt < 400)) {
    return productsRequest;
  }
  return requestProducts();
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = async function handler(request, response) {
  const query = request.query || {};
  const key = String(query.key || query.product || '').trim();
  const wantedVer = String(query.v || '').trim();
  const notFound = () => {
    response.statusCode = 404;
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store, max-age=0');
    response.end('Not found');
  };

  if (!key) { notFound(); return; }

  const pick = (products) => {
    const product = products && typeof products === 'object' ? products[key] : null;
    if (!product || product.hidden) { return { product: null, raw: '', match: false }; }
    const raw = String(product.image || product.imageUrl || '').trim();
    if (!raw) { return { product: null, raw: '', match: false }; }
    if (wantedVer && imageVer(raw) !== wantedVer) { return { product, raw, match: false }; }
    return { product, raw, match: true };
  };

  let products = await loadProducts(false);
  let found = pick(products);
  if (!found.match) {
    // Either the stored photo changed (stale in-memory copy) or the product is
    // new. Re-read Firebase, retrying briefly while the admin's save lands.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) { await delay(350 * attempt); }
      products = await loadProducts(true);
      found = pick(products);
      if (found.match) { break; }
    }
  }
  if (!found.match) { notFound(); return; }

  const raw = found.raw;

  if (/^https?:\/\//i.test(raw)) {
    response.statusCode = 302;
    response.setHeader('Location', raw);
    response.setHeader('Cache-Control', wantedVer
      ? 'public, max-age=604800, s-maxage=2592000, immutable'
      : 'public, max-age=300, s-maxage=3600');
    response.end();
    return;
  }

  const match = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp|avif|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) { notFound(); return; }

  const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const bytes = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!bytes.length) { notFound(); return; }

  response.statusCode = 200;
  response.setHeader('Content-Type', mime);
  response.setHeader('Content-Length', String(bytes.length));
  // Versioned URLs are content-addressed: the bytes are guaranteed to match
  // the hash in the URL, so every cache may keep them. Unversioned legacy
  // URLs keep changing in place, so they must stay short-lived.
  response.setHeader('Cache-Control', wantedVer
    ? 'public, max-age=604800, s-maxage=2592000, immutable'
    : 'public, max-age=300, s-maxage=3600, stale-while-revalidate=300');
  response.end(bytes);
};

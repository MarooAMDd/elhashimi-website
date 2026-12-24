'use strict';

/*
 * Serves the product photo stored in Firebase as a real image URL.
 * Product images are compressed JPEG data URLs inside Realtime Database;
 * social crawlers and structured-data validators need an http(s) image URL,
 * so /api/product-image?key=<key> exposes the same bytes without duplicating
 * the photo in the page HTML.
 */

const https = require('https');

const SOURCE = 'https://elhashimi-40b8c-default-rtdb.firebaseio.com/store_state/app_admin_products/value.json';

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: { 'User-Agent': 'ElHashimi-ProductImage/1.0', 'Accept': 'application/json' },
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
// image requests of one page load do not each re-download it.
let productsCache = { at: 0, data: null };

module.exports = async function handler(request, response) {
  const query = request.query || {};
  const key = String(query.key || query.product || '').trim();
  const notFound = () => {
    response.statusCode = 404;
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.end('Not found');
  };

  if (!key) { notFound(); return; }

  let products = productsCache.data;
  if (!products || Date.now() - productsCache.at > 60 * 1000) {
    try {
      products = deepParse(await fetchText(SOURCE));
      productsCache = { at: Date.now(), data: products };
    } catch (error) { products = productsCache.data; }
  }
  const product = products && typeof products === 'object' ? products[key] : null;
  if (!product || product.hidden) { notFound(); return; }

  const raw = String(product.image || product.imageUrl || '').trim();

  if (/^https?:\/\//i.test(raw)) {
    response.statusCode = 302;
    response.setHeader('Location', raw);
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
  response.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=86400, stale-while-revalidate=604800');
  response.end(bytes);
};

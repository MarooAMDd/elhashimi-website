'use strict';

const https = require('https');

const SITE = 'https://elhashimi.vercel.app';
const SOURCE = 'https://elhashimi-40b8c-default-rtdb.firebaseio.com/store_state/app_admin_products/value.json';
const FALLBACK_URL = SITE + '/shop.html';

function escapeXml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: {
        'User-Agent': 'ElHashimi-Sitemap/1.0',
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

// The store saves each collection as a JSON string inside Firebase.
function deepParse(value) {
  let current = value;
  for (let index = 0; index < 5 && typeof current === 'string'; index += 1) {
    try { current = JSON.parse(current); } catch (error) { break; }
  }
  return current;
}

function lastModified(product) {
  const raw = product && (product.updatedAt || product.createdAt);
  if (!raw) { return ''; }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) { return ''; }
  return date.toISOString().slice(0, 10);
}

module.exports = async function handler(request, response) {
  response.setHeader('Content-Type', 'application/xml; charset=utf-8');
  response.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');

  let products = null;
  try {
    products = deepParse(await fetchText(SOURCE));
  } catch (error) {
    products = null;
  }

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
  ];

  if (products && typeof products === 'object' && !Array.isArray(products)) {
    Object.keys(products).forEach((key) => {
      const product = products[key] || {};
      if (!key || !product.name || product.hidden) { return; }
      const location = SITE + '/product.html?product=' + encodeURIComponent(key);
      const modified = lastModified(product);
      lines.push('  <url>');
      lines.push('    <loc>' + escapeXml(location) + '</loc>');
      if (modified) { lines.push('    <lastmod>' + modified + '</lastmod>'); }
      lines.push('  </url>');
    });
  }

  // Keep the child sitemap valid if Firebase is temporarily unreachable.
  if (lines.length === 2) {
    lines.push('  <url><loc>' + FALLBACK_URL + '</loc></url>');
  }

  lines.push('</urlset>');
  response.statusCode = 200;
  response.end(lines.join('\n'));
};

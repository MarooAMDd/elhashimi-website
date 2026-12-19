'use strict';

/*
 * Edge-cached snapshot of the public storefront state.
 *
 * A cold visitor has no localStorage cache and used to download the whole
 * catalog straight from Realtime Database. The product record alone is about
 * 1 MB (compressed photos are stored as data URLs), which can take minutes on
 * a fresh Firebase connection. This function fetches the same documents from
 * Firebase server-side (the deployment already talks to Firebase for
 * product-page.js) and lets Vercel's edge cache answer every other visitor:
 *
 *   GET /api/store-snapshot
 *
 * The storefront paints from this snapshot, then keeps its live Firebase
 * listeners for updates. Admin-only and per-visitor documents are not
 * included here; they still arrive through the live listeners.
 */

const https = require('https');

const DB = 'https://elhashimi-40b8c-default-rtdb.firebaseio.com/store_state/';
// Public catalog/settings only: visitor analytics and customer receipts are
// personal data and are never part of this publicly cached response.
const IDS = [
  'app_admin_settings', 'app_admin_products', 'app_admin_categories',
  'app_admin_variants', 'app_admin_galleries', 'app_admin_comments',
  'app_admin_product_fields'
];

function fetchJson(url) {
  return new Promise((resolve) => {
    const request = https.get(url, {
      headers: { 'User-Agent': 'ElHashimi-StoreSnapshot/1.0', 'Accept': 'application/json' },
      timeout: 8000
    }, (response) => {
      if (response.statusCode !== 200) { response.resume(); resolve(null); return; }
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (error) { resolve(null); }
      });
    });
    request.on('timeout', () => request.destroy(new Error('Firebase timeout')));
    request.on('error', () => resolve(null));
  });
}

module.exports = async (req, res) => {
  const results = await Promise.all(IDS.map((id) =>
    fetchJson(DB + encodeURIComponent(id) + '.json').then((data) => ({ id, data }))
  ));

  const docs = {};
  results.forEach(({ id, data }) => {
    if (data && typeof data === 'object') {
      docs[id] = { key: typeof data.key === 'string' ? data.key : id, value: data.value };
    } else if (typeof data === 'string') {
      // Some keys are stored as a bare JSON string instead of {key, value}.
      docs[id] = { key: id, value: data };
    }
  });

  // The catalog is the minimum the storefront needs to paint; without it the
  // client should fall back to its live Firebase listeners.
  if (!docs.app_admin_products) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ ok: false }));
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  // Serve stale instantly while refreshing in the background, so a visitor
  // never waits for the Firebase round-trip after the first warm request.
  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
  res.end(JSON.stringify({ ok: true, at: Date.now(), docs: docs }));
};

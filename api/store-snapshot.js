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
 * listeners for updates. The admin-only and per-visitor documents are not
 * included here; they still arrive through the live listeners.
 */

const https = require('https');

const DB = 'https://elhashimi-40b8c-default-rtdb.firebaseio.com/store_state/';
const IDS = [
  'app_admin_settings', 'app_admin_products', 'app_admin_categories',
  'app_admin_variants', 'app_admin_galleries', 'app_admin_comments',
  'app_admin_product_fields', 'app_admin_visitors', 'app_admin_receipts'
];

function fetchJson(url) {
  return new Promise((resolve) => {
    const request = https.get(url, {
      headers: { 'User-Agent': 'ElHashimi-StoreSnapshot/1.0', 'Accept': 'application/json' },
      timeout: 8000
    }, (response) => {
      if (response.statusCode !== 200) { response.resume(); resolve({ error: 'status ' + response.statusCode }); return; }
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        try { resolve({ data: JSON.parse(body), status: response.statusCode, len: body.length, raw: body.slice(0, 120) }); }
        catch (error) { resolve({ error: 'json', status: response.statusCode, len: body.length, raw: body.slice(0, 120) }); }
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', (error) => resolve({ error: String(error && error.message || error) }));
  });
}

module.exports = async (req, res) => {
  const query = (req && req.query) || {};
  const only = query.only ? String(query.only) : '';
  const ids = only ? [only] : IDS;
  const results = await Promise.all(ids.map((id) =>
    fetchJson(DB + encodeURIComponent(id) + '/value.json').then((result) => ({ id, result }))
  ));

  const docs = {};
  const failed = {};
  results.forEach(({ id, result }) => {
    if (result && result.data && typeof result.data === 'object') { docs[id] = result.data; }
    else { failed[id] = result || 'empty'; }
  });

  // The catalog is the minimum the storefront needs to paint; without it the
  // client should fall back to its live Firebase listeners.
  if (!only && !docs.app_admin_products) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ ok: false, failed: failed }));
    return;
  }
  if (only) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ ok: !!docs[only], doc: docs[only] ? { key: docs[only].key, valueLength: String(docs[only].value || '').length } : null, failed: failed }));
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  // Serve stale instantly while refreshing in the background, so a visitor
  // never waits for the Firebase round-trip after the first warm request.
  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
  res.end(JSON.stringify({ ok: true, at: Date.now(), docs: docs }));
};

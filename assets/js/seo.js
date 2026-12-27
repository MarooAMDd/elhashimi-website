/* Product page SEO: keep the static shell indexable, then refine the title,
 * description, canonical, social tags and Product structured data as soon as
 * the real Firebase product is painted. */
(function () {
  'use strict';

  var detail = document.getElementById('productDetail');
  if (!detail) { return; }

  var SITE = 'https://elhashimi.vercel.app';
  var SHOP_URL = SITE + '/shop.html';
  var OG_IMAGE = SITE + '/assets/images/logo/logo-og.png';
  var ORG_ID = SITE + '/#organization';
  var pageGraph = document.getElementById('page-jsonld');
  var initialGraph = pageGraph ? pageGraph.textContent : '';
  var productGraph = document.getElementById('product-jsonld');
  var requestedKey = '';
  var lastSignature = '';

  try {
    var params = new URLSearchParams(window.location.search);
    requestedKey = params.get('product') || params.get('app_product') || '';
  } catch (error) { requestedKey = ''; }
  if (!requestedKey) { requestedKey = detail.getAttribute('data-product-key') || ''; }

  function store(key, fallback) {
    return window.StoreState ? window.StoreState.get(key, fallback) : fallback;
  }

  function clean(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  // Same fingerprint app.js uses for /api/product-image version tags.
  function imageVer(raw) {
    var s = String(raw || '');
    var h = 5381;
    for (var i = 0; i < s.length; i += 997) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
    for (var j = Math.max(0, s.length - 64); j < s.length; j++) { h = ((h << 5) + h + s.charCodeAt(j)) | 0; }
    h = ((h << 5) + h + s.length) | 0;
    return (h >>> 0).toString(36);
  }

  function shorten(value, max) {
    var text = clean(value);
    if (text.length <= max) { return text; }
    text = text.slice(0, max - 1);
    var cut = text.lastIndexOf(' ');
    if (cut > max * 0.6) { text = text.slice(0, cut); }
    return text.replace(/[،,.;؛:\-\s]+$/, '') + '…';
  }

  function productFor(key) {
    if (!key) { return null; }
    if (window.adminProductState) {
      var state = window.adminProductState(key);
      if (state && state.product && state.product.name) { return state.product; }
    }
    var all = store('app_admin_products', {});
    return all && all[key] ? all[key] : null;
  }

  function variantsFor(key) {
    if (!key) { return []; }
    if (window.adminProductState) {
      var state = window.adminProductState(key);
      if (state && state.variants && state.variants.length) { return state.variants; }
    }
    var all = store('app_admin_variants', {});
    var list = all && all[key];
    if (!list) { return []; }
    return Object.keys(list).map(function (uid) {
      return Object.assign({ uid: uid }, list[uid] || {});
    });
  }

  function reviewsFor(key) {
    var all = store('app_admin_comments', []);
    if (!Array.isArray(all)) { return []; }
    return all.filter(function (comment) {
      return comment && comment.productKey === key && comment.approved !== false &&
        Number(comment.rating) > 0 && clean(comment.text || comment.comment);
    });
  }

  function absoluteImage(value) {
    var text = String(value || '').trim();
    if (!text) { return ''; }
    if (/^(data:|blob:|idb:)/i.test(text)) { return ''; }
    if (/^https?:\/\//i.test(text)) { return text; }
    if (/^\/\//.test(text)) { return 'https:' + text; }
    return SITE + '/' + text.replace(/^\.?\//, '');
  }

  function productImages(product, key) {
    var out = [];
    function add(value) {
      var text = String(value || '').trim();
      if (/^data:/i.test(text)) {
        // Expose the inline photo as a real cached URL so structured data and
        // social previews get an http(s) image instead of nothing.
        var api = SITE + '/api/product-image?key=' + encodeURIComponent(key) + '&v=' + imageVer(text) + '&s=2';
        if (out.indexOf(api) === -1) { out.push(api); }
        return;
      }
      var url = absoluteImage(text);
      if (url && out.indexOf(url) === -1) { out.push(url); }
    }
    add(product.image);
    if (window.adminProductState) {
      var state = window.adminProductState(key);
      (state && state.gallery ? state.gallery : []).forEach(add);
    }
    return out.length ? out.slice(0, 6) : [OG_IMAGE];
  }

  function priceRange(product, variants) {
    var prices = [Number(product.price) || 0];
    variants.forEach(function (variant) {
      if (variant && variant.available !== false) { prices.push(Number(variant.price) || 0); }
    });
    prices = prices.filter(function (price) { return price > 0; });
    if (!prices.length) { return null; }
    return {
      low: Math.min.apply(null, prices),
      high: Math.max.apply(null, prices),
      count: prices.length
    };
  }

  function setMeta(attribute, name, content) {
    var selector = 'meta[' + attribute + '="' + name.replace(/"/g, '\\"') + '"]';
    var element = document.querySelector(selector);
    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(attribute, name);
      document.head.appendChild(element);
    }
    element.setAttribute('content', content);
  }

  function setCanonical(url) {
    var link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', url);
  }

  function updatePageGraph(url, title, description, productName, productId) {
    if (!pageGraph || !initialGraph) { return; }
    var data;
    try { data = JSON.parse(initialGraph); } catch (error) { return; }
    var nodes = data['@graph'] || [];
    var webpage = nodes.filter(function (node) { return node && node['@type'] === 'WebPage'; })[0];
    if (webpage) {
      webpage['@id'] = url + '#webpage';
      webpage.url = url;
      webpage.name = title;
      webpage.description = description;
      webpage.mainEntity = { '@id': productId };
      webpage.breadcrumb = { '@id': url + '#breadcrumb' };
    }
    var breadcrumb = nodes.filter(function (node) { return node && node['@type'] === 'BreadcrumbList'; })[0];
    if (breadcrumb) {
      breadcrumb['@id'] = url + '#breadcrumb';
      breadcrumb.itemListElement = [
        { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: 'المتجر', item: SHOP_URL },
        { '@type': 'ListItem', position: 3, name: productName, item: url }
      ];
    }
    pageGraph.textContent = JSON.stringify(data);
  }

  function resetPageGraph() {
    if (pageGraph && initialGraph) { pageGraph.textContent = initialGraph; }
  }

  function writeProductGraph(schema) {
    if (!schema) {
      if (productGraph && productGraph.parentNode) { productGraph.parentNode.removeChild(productGraph); }
      productGraph = null;
      return;
    }
    if (!productGraph) {
      productGraph = document.createElement('script');
      productGraph.type = 'application/ld+json';
      productGraph.id = 'product-jsonld';
      document.head.appendChild(productGraph);
    }
    productGraph.textContent = JSON.stringify(schema);
  }

  function productSchema(product, key, canonical, images, variants) {
    var description = clean(product.description || product.short || product.name);
    var schema = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      '@id': canonical + '#product',
      name: clean(product.name),
      description: description,
      sku: key,
      productID: key,
      category: clean(product.category),
      brand: { '@type': 'Brand', name: 'الهاشمي للعسل الجبلي' },
      image: images,
      url: canonical
    };
    if (!schema.category) { delete schema.category; }

    var range = priceRange(product, variants);
    if (range && range.high > range.low) {
      // Different package sizes have different prices, so publish the range
      // instead of a single price that contradicts the visible page.
      schema.offers = {
        '@type': 'AggregateOffer',
        url: canonical,
        priceCurrency: 'EGP',
        lowPrice: range.low,
        highPrice: range.high,
        offerCount: range.count,
        availability: 'https://schema.org/InStock',
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@id': ORG_ID },
        eligibleRegion: { '@type': 'Country', name: 'مصر' }
      };
    } else if (range) {
      schema.offers = {
        '@type': 'Offer',
        url: canonical,
        priceCurrency: 'EGP',
        price: range.low,
        availability: 'https://schema.org/InStock',
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@id': ORG_ID },
        eligibleRegion: { '@type': 'Country', name: 'مصر' }
      };
    }

    var labels = {
      source: 'المصدر',
      origin: 'بلد المنشأ',
      color: 'اللون',
      texture: 'القوام',
      taste: 'الطعم',
      shelf: 'مدة الصلاحية',
      storage: 'التخزين'
    };
    if (product.specs && typeof product.specs === 'object') {
      var properties = Object.keys(product.specs).filter(function (specKey) {
        return clean(product.specs[specKey]) &&
          (!product.specVisible || product.specVisible[specKey] !== false);
      }).map(function (specKey) {
        return {
          '@type': 'PropertyValue',
          name: labels[specKey] || specKey,
          value: clean(product.specs[specKey])
        };
      });
      if (properties.length) { schema.additionalProperty = properties; }
    }

    var reviews = reviewsFor(key);
    if (reviews.length) {
      var total = reviews.reduce(function (sum, review) { return sum + Number(review.rating); }, 0);
      var average = Math.round((total / reviews.length) * 10) / 10;
      schema.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: average,
        reviewCount: reviews.length,
        bestRating: 5,
        worstRating: 1
      };
      schema.review = reviews.slice(0, 5).map(function (review) {
        return {
          '@type': 'Review',
          author: { '@type': 'Person', name: clean(review.name) || 'عميل' },
          reviewRating: {
            '@type': 'Rating',
            ratingValue: Number(review.rating),
            bestRating: 5,
            worstRating: 1
          },
          reviewBody: clean(review.text || review.comment)
        };
      });
    }
    return schema;
  }

  function markUnavailable() {
    lastSignature = '';
    var title = 'المنتج غير موجود | الهاشمي للعسل الجبلي';
    var description = 'المنتج الذي تبحث عنه غير متوفر حاليًا. تصفح متجر الهاشمي للعسل الجبلي لاكتشاف أجود أنواع العسل الطبيعي.';

    document.title = title;
    setMeta('name', 'robots', 'noindex,follow');
    setCanonical(SHOP_URL);
    setMeta('name', 'description', description);
    setMeta('property', 'og:type', 'website');
    setMeta('property', 'og:url', SHOP_URL);
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:image', OG_IMAGE);
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', description);
    setMeta('name', 'twitter:image', OG_IMAGE);
    setMeta('itemprop', 'name', title);
    setMeta('itemprop', 'description', description);
    setMeta('itemprop', 'image', OG_IMAGE);
    resetPageGraph();
    writeProductGraph(null);
  }

  function apply() {
    var key = detail.getAttribute('data-product-key') || requestedKey;
    var product = productFor(key);
    if (!product || !clean(product.name) || product.hidden) {
      markUnavailable();
      return;
    }

    var canonical = SITE + '/product/' + encodeURIComponent(key);
    var productName = clean(product.name);
    var title = productName + ' | الهاشمي للعسل الجبلي';
    var description = clean(product.short || product.description || '');
    if (!description) {
      description = productName + ' من الهاشمي للعسل الجبلي، عسل طبيعي 100% مع توصيل لجميع محافظات مصر.';
    }
    if (description.length < 110) {
      description += ' توصيل لجميع محافظات مصر والدفع عند الاستلام.';
    }
    description = shorten(description, 160);

    var variants = variantsFor(key);
    var images = productImages(product, key);
    var image = images[0] || OG_IMAGE;
    var schema = productSchema(product, key, canonical, images, variants);

    var signature = JSON.stringify({
      key: key,
      name: productName,
      category: product.category || '',
      short: product.short || '',
      description: product.description || '',
      price: schema.offers ? (schema.offers.price || schema.offers.lowPrice || 0) : 0,
      highPrice: schema.offers ? (schema.offers.highPrice || 0) : 0,
      images: images,
      reviews: reviewsFor(key).map(function (review) {
        return { rating: review.rating, text: clean(review.text || review.comment), name: clean(review.name) };
      })
    });
    if (signature === lastSignature) { return; }
    lastSignature = signature;

    document.title = title;
    setMeta('name', 'robots', 'index,follow');
    setCanonical(canonical);
    setMeta('name', 'description', description);
    setMeta('property', 'og:type', 'product');
    setMeta('property', 'og:url', canonical);
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:image', image);
    setMeta('property', 'og:image:alt', productName + ' - الهاشمي للعسل الجبلي');
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', description);
    setMeta('name', 'twitter:image', image);
    setMeta('itemprop', 'name', title);
    setMeta('itemprop', 'description', description);
    setMeta('itemprop', 'image', image);

    updatePageGraph(canonical, title, description, productName, canonical + '#product');
    writeProductGraph(schema);
  }

  function schedule() {
    window.setTimeout(apply, 0);
  }

  document.addEventListener('admin:applied', schedule);
  document.addEventListener('product:ready', schedule);
  window.addEventListener('comments:changed', schedule);
  document.addEventListener('DOMContentLoaded', function () {
    if (window.STORE_READY && typeof window.STORE_READY.then === 'function') {
      window.STORE_READY.then(schedule, schedule);
    } else {
      schedule();
    }
  });
  // Last-resort fallback for browsers where the Firebase promise is delayed.
  window.setTimeout(apply, 6000);
})();

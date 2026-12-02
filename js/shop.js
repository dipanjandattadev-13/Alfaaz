/**
 * shop.js — Category tabs, product rendering, Firestore-backed
 * • Loads products from /products collection in Firestore
 * • Falls back to hardcoded data if Firestore unavailable

 * • Empty categories show "Coming Soon" — auto-clears when products added
 */
(function () {
  'use strict';

  /* ── Bundled fallback catalogue (js/demo-products.js) ── */
  var FALLBACK = window.AlfaazDemo ? window.AlfaazDemo.catalogue
    : { featured:[], earrings:[], pendants:[], rings:[], bracelets:[], anklets:[], accessories:[] };

  /* ── DOM refs ──────────────────────────────────────────────── */
  var grid     = document.getElementById('shop-grid');
  var coming   = document.getElementById('shop-coming-soon');
  var countEl  = document.getElementById('shop-count');
  var tabsWrap = document.getElementById('shop-tabs');
  if (!grid || !tabsWrap) return;

  var tabs       = tabsWrap.querySelectorAll('.shop__tab');
  var sortSelect = document.getElementById('shop-sort');
  var allProducts = {}; // populated from Firestore or fallback
  var currentCat  = 'featured';
  var currentSort = 'newest';

  /* ── Sorting ───────────────────────────────────────────────── */
  function sortItems(items) {
    if (currentSort === 'newest') return items;
    var sorted = items.slice();
    sorted.sort(function (a, b) {
      var pa = (a.prices && a.prices.IN) || 0;
      var pb = (b.prices && b.prices.IN) || 0;
      return currentSort === 'price-asc' ? pa - pb : pb - pa;
    });
    return sorted;
  }

  /* ── INR price helper ──────────────────────────────────────── */
  function formatPrice(product) {
    var inr = (product.prices && product.prices.IN) || 0;
    return '₹' + inr.toLocaleString('en-IN');
  }

  /* ── Build card HTML ───────────────────────────────────────── */
  function buildCard(p) {
    var id       = p.id || (p.name || '').toLowerCase().replace(/\s+/g,'-');
    var href     = 'product-details.html?id=' + id;
    var img0     = (p.images || [])[0] || '';
    var img1     = (p.images || [])[1] || img0;
    var badge    = p.badge ? '<span class="product-card__badge">' + p.badge + '</span>' : '';
    var reviews  = p.reviews || [];
    var rc       = p.reviewCount != null ? p.reviewCount : reviews.length || 0;
    var avgStars = p.avgStars    != null
      ? Math.min(5, Math.max(1, Math.round(p.avgStars)))
      : (reviews.length
          ? Math.round(reviews.reduce(function(s,r){ return s+(r.stars||5); }, 0) / reviews.length)
          : 5);
    var stars    = '★'.repeat(avgStars) + '☆'.repeat(5 - avgStars);
    var priceStr = formatPrice(p);
    /* Always show the category name — never the old 'type' field */
    var cat  = (p.category || 'jewelry');
    var type = cat.charAt(0).toUpperCase() + cat.slice(1);


    return (
      '<a href="' + href + '" class="product-card group">' +
        '<div class="product-card__base-img">' +
          '<img src="' + img0 + '" alt="' + p.name + '" loading="lazy" onerror="this.onerror=null;this.src=\'logo.png\'" />' +
        '</div>' +
        '<div class="product-card__hover-img" style="background-image:url(\'' + img1 + '\');">' +
          '<div class="product-card__hover-gradient"></div>' +
        '</div>' +
        '<div class="product-card__topbar">' +
          '<h2 class="product-card__type">' + type + '</h2>' +
          badge +
        '</div>' +
        '<div class="product-card__bottom-info">' +
          '<div class="product-card__stars">' +
            '<span>' + stars + '</span>' +
            '<span class="product-card__reviews">(' + rc.toLocaleString('en-IN') + ')</span>' +
          '</div>' +
          '<div class="product-card__meta">' +
            '<div>' +
              '<h3 class="product-card__title">' + p.name + '</h3>' +
              '<p class="product-card__subtitle">' + (p.subtitle||'') + '</p>' +
            '</div>' +
            '<span class="product-card__price">' + priceStr + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="product-card__hover-cta">' +
          '<button type="button" tabindex="-1" aria-hidden="true" class="product-card__cta-btn">BUY ' + p.name + ' — ' + priceStr + '</button>' +
        '</div>' +
      '</a>'
    );
  }

  /* ── Render category ───────────────────────────────────────── */
  function renderCategory(key) {
    currentCat = key;
    var items  = sortItems(allProducts[key] || []);

    if (items.length === 0) {
      grid.style.display   = 'none';
      coming.style.display = 'flex';
      if (countEl) countEl.textContent = '0 products';
      return;
    }

    coming.style.display = 'none';
    grid.style.display   = '';

    var html = '';
    for (var i = 0; i < items.length; i++) html += buildCard(items[i]);
    grid.innerHTML = html;
    if (countEl) countEl.textContent = items.length + ' product' + (items.length !== 1 ? 's' : '');
  }

  /* ── Tab clicks ────────────────────────────────────────────── */
  tabsWrap.addEventListener('click', function (e) {
    var btn = e.target.closest('.shop__tab');
    if (!btn) return;
    tabs.forEach(function(t){ t.classList.remove('shop__tab--active'); });
    btn.classList.add('shop__tab--active');
    renderCategory(btn.getAttribute('data-category'));
  });

  /* ── Sort dropdown ─────────────────────────────────────────── */
  if (sortSelect) {
    sortSelect.addEventListener('change', function () {
      currentSort = this.value;
      renderCategory(currentCat);
    });
  }

  /* ── Load from Firestore ───────────────────────────────────── */
  function loadFromFirestore() {
    function waitForFirestore(tries) {
      tries = tries || 0;
      if (!window.firebaseDb) {
        if (tries < 20) setTimeout(function(){ waitForFirestore(tries+1); }, 250);
        else useFallback();
        return;
      }
      // Dynamically import Firestore functions
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js')
        .then(function(fb) {
          return Promise.race([
            fb.getDocs(fb.collection(window.firebaseDb, 'products')),
            new Promise(function(_, reject) {
              setTimeout(function() { reject(new Error('timeout')); }, 6000);
            })
          ]);
        })
        .then(function(snap) {
          if (snap.empty) { useFallback(); return; }
          // Build allProducts map by category
          var map = { featured:[], earrings:[], pendants:[], rings:[], bracelets:[], anklets:[], accessories:[] };
          snap.forEach(function(d) {
            var p = Object.assign({ id: d.id }, d.data());
            if (!p.name) return;
            // Add to its category
            var cat = (p.category || 'featured').toLowerCase();
            if (!map[cat]) map[cat] = [];
            map[cat].push(p);
            // Also add to featured if it's the featured category or has a 'featured' flag
            if (cat !== 'featured' && p.featured) map.featured.push(p);
          });
          // If featured is empty, populate from first items of other cats
          if (map.featured.length === 0) {
            var all = [];
            Object.keys(map).forEach(function(k) { if(k!=='featured') all = all.concat(map[k]); });
            map.featured = all.slice(0,6);
          }
          allProducts = map;
          renderCategory(currentCat);
        })
        .catch(function(e) {
          console.warn('[Shop] Firestore load failed:', e.message);
          useFallback();
        });
    }
    waitForFirestore();
  }

  function renderLoading() {
    if (coming) coming.style.display = 'none';
    if (grid) {
      grid.style.display = '';
      grid.innerHTML = '<p class="shop__loading">Loading collection…</p>';
    }
    if (countEl) countEl.textContent = 'Loading…';
  }

  function useFallback() {
    allProducts = FALLBACK;
    renderCategory(currentCat);
  }

  /* ── Initial load ──────────────────────────────────────────── */
  // Set initial category from URL param
  var urlCat   = new URLSearchParams(window.location.search).get('cat') || 'featured';
  var validCats= ['featured','earrings','pendants','rings','bracelets','anklets','accessories'];
  currentCat   = validCats.indexOf(urlCat) !== -1 ? urlCat : 'featured';

  tabs.forEach(function(t) {
    t.classList.toggle('shop__tab--active', t.getAttribute('data-category') === currentCat);
  });

  // Wait for the live catalogue; fall back only if Firestore is unavailable
  renderLoading();
  loadFromFirestore();

})();

/**
 * cms.js — in-place administration for the storefront.
 *
 * Admin mode is enabled only for the allowlisted administrator UID. It edits
 * page text, images, footer links, influencer media and products directly on
 * the live page and saves to Firestore.
 */

import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  doc, getDoc, setDoc, collection, getDocs,
  deleteDoc, updateDoc, serverTimestamp, runTransaction
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { ADMIN_UIDS } from './firebase-config.js';

/* Only the allowlisted administrator UID may enter admin mode. Mirrors firestore.rules. */
function isAllowedAdmin(user) {
  return !!user && ADMIN_UIDS.includes(user.uid);
}

/* ─── Page identity ───────────────────────────────────────────── */
// "/" and "/index.html" serve the same page; both use siteContent/home.
const _rawSlug = (location.pathname.split('/').pop().replace('.html','') || 'home').toLowerCase();
const PAGE_SLUG = _rawSlug === 'index' ? 'home' : _rawSlug;
const IS_PDP    = PAGE_SLUG === 'product-details'; // product detail page

/* ─── Constants ───────────────────────────────────────────────── */
const CATEGORIES = ['rings','pendants','earrings','bracelets','anklets','accessories'];

/* Media URLs must be absolute http(s) links — no Firebase Storage in this edition. */
function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch (_) { return false; }
}

/* Channel-specific validation for footer contact links */
function safeSocialHref(key, value) {
  if (!value) return null;
  const v = String(value).trim();
  try {
    if (key === 'email') return v.startsWith('mailto:') ? v : null;
    if (key === 'call')  return v.startsWith('tel:') ? v : null;
    const u = new URL(v);
    if (key === 'whatsapp') {
      return u.protocol === 'https:' && ['wa.me', 'api.whatsapp.com'].includes(u.hostname) ? v : null;
    }
    if (key === 'instagram' || key === 'facebook') {
      const hosts = key === 'instagram'
        ? ['instagram.com', 'www.instagram.com']
        : ['facebook.com', 'www.facebook.com', 'fb.com', 'www.fb.com'];
      return u.protocol === 'https:' && hosts.includes(u.hostname) ? v : null;
    }
  } catch (_) { return null; }
  return null;
}

/* IDs that belong to product-details.js — cms.js must never touch these */
const PDP_SKIP_IDS = new Set([
  'pdp-name','pdp-subtitle','pdp-type','pdp-price','pdp-description',
  'pdp-reviews','pdp-breadcrumb-name','pdp-main-img','pdp-thumbs',
  'pdp-qty-num','pdp-qty-minus','pdp-qty-plus','pdp-buy-now','pdp-add-to-cart'
]);



/* ─── State ─────────────────────────────────────────────── */
let cmsData  = {};
let isAdmin  = false;
let auth, db;
let _ckSeq   = 0;
let _activeTab = 'all';

/*
 * DIRTY TRACKING — only what the admin ACTUALLY changed gets saved.
 * This is the core safety net that prevents any CMS save from ever
 * wiping unrelated Firestore data.
 */
let _dirtyPageData   = {};   // { ck: value } — text/img edits
let _dirtySocial     = {};   // { key: href } — footer social links
let _dirtyInfluencer = [];   // [{ idx, type, url }] — influencer cards

/* ─── Elements to skip when assigning CMS keys ────────────────── */
const SKIP_ANCESTOR = [
  '#cms-admin-bar','.cms-panel','.cms-modal-overlay','#cms-login-modal',
  'header','.navbar','.nav-links','.nav-inner','.mega-menu','.mobile-menu',
  '.products__scroll',   // homepage featured carousel — Firestore-driven, no inline edit
  '.shop-grid',          // shop page grid — Firestore-driven
  '.influencer__controls',
  '.alfaaz-toast-container',
  '#checkout-modal','.checkout-backdrop',
  '.pdp-related',
  '.site-footer',        // structural navigation/social links, not editable copy
].join(',');

const SKIP_TAGS = new Set([
  'SCRIPT','STYLE','META','LINK','HEAD','HTML','BODY','NOSCRIPT',
  'SVG','PATH','POLYLINE','LINE','RECT','CIRCLE','POLYGON','DEFS',
  'G','USE','SYMBOL','CLIPPATH','FILTER','MASK',
  'BUTTON','SELECT','OPTION','INPUT','TEXTAREA','IFRAME','VIDEO','SOURCE'
]);

function isSkipped(el) {
  if (!el || el.nodeType !== 1) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  // On the product-detail page, skip the dynamic product fields
  if (IS_PDP && el.id && PDP_SKIP_IDS.has(el.id)) return true;
  if (el.closest && el.closest(SKIP_ANCESTOR)) return true;
  if (el.classList.contains('nav-logo') || el.classList.contains('nav-brand-logo__img')) return true;
  if (el.classList.contains('cart-count-text') || el.classList.contains('cart-badge')) return true;
  if (el.classList.contains('products__arrow') || el.classList.contains('influencer__arrow')) return true;
  return false;
}

/* ─── Boot ────────────────────────────────────────────────────── */
function boot() {
  if (!window.firebaseAuth || !window.firebaseDb) return setTimeout(boot, 80);
  auth = window.firebaseAuth;
  db   = window.firebaseDb;

  // Fetch saved content immediately (for all visitors)
  fetchAndHydrate();

  // Watch auth state
  onAuthStateChanged(auth, user => {
    if (user && !isAllowedAdmin(user)) {
      // Never expose the CMS UI to ordinary customers; keep their session intact
      teardownAdminUI();
      sessionStorage.removeItem('cms-admin');
      if (window.location.hash === '#admin') {
        showLoginModal('This account is not authorised for admin access.');
      }
      return;
    }
    if (user) {
      // Logged in — activate admin if triggered by hash OR by previous session
      if (window.location.hash === '#admin' || sessionStorage.getItem('cms-admin') === '1') {
        enableAdminMode();
      }
    } else {
      // Logged out — tear down any active editor and clear the session
      teardownAdminUI();
      sessionStorage.removeItem('cms-admin');
      if (window.location.hash === '#admin') showLoginModal();
    }
  });

  // Hash trigger (visiting any page#admin manually)
  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#admin') {
      if (isAllowedAdmin(auth.currentUser)) enableAdminMode();
      else showLoginModal();
    }
  });

  // Immediate check on page load
  if (window.location.hash === '#admin') {
    if (isAllowedAdmin(auth.currentUser)) enableAdminMode();
    else showLoginModal();
  }
}

/* ─── Fetch saved content + hydrate DOM ──────────────────────── */
async function fetchAndHydrate() {
  try {
    const [pageSnap, mainSnap] = await Promise.all([
      getDoc(doc(db, 'siteContent', PAGE_SLUG)),
      getDoc(doc(db, 'siteContent', 'main'))
    ]);
    if (pageSnap.exists()) cmsData = pageSnap.data();
    const social = mainSnap.exists() ? (mainSnap.data().social || {}) : {};

    assignCmsKeys();
    hydrateDOM();
    hydrateFooterSocial(social);

    // Hydrate influencer cards from saved data
    if (PAGE_SLUG === 'home') {
      hydrateInfluencerCards(pageSnap.exists() ? (pageSnap.data().influencerCards || []) : []);
    }
  } catch (e) {
    console.warn('[CMS] Could not fetch content:', e.message);
    assignCmsKeys(); // still assign keys even if fetch fails
  }
}

function assignCmsKeys() {
  _ckSeq = 0;
  document.querySelectorAll('h1,h2,h3,h4,p,span,a,img').forEach(el => {
    if (isSkipped(el)) return;
    if (el.dataset.ck) return; // already keyed
    if (el.dataset.cmsKey) { el.dataset.ck = el.dataset.cmsKey; return; } // legacy support
    if (el.tagName !== 'IMG' && !el.textContent.trim()) return; // skip empty text
    if (el.tagName === 'A' && el.querySelector('div,article,section,img')) return; // skip wrapper links
    el.dataset.ck = `${PAGE_SLUG}_${el.tagName.toLowerCase()}_${++_ckSeq}`;
  });
}

function hydrateDOM() {
  document.querySelectorAll('[data-ck]').forEach(el => {
    const ck = el.dataset.ck;
    if (ck in _dirtyPageData) return; // never overwrite an active admin draft
    const val = cmsData[ck];
    if (!val) return;
    if (el.tagName === 'IMG') el.src = val;
    else if (el.tagName === 'A') el.textContent = val;
    else el.innerHTML = val;
  });
}

function hydrateFooterSocial(social) {
  document.querySelectorAll('[data-cms-social]').forEach(el => {
    const key = el.dataset.cmsSocial;
    const href = safeSocialHref(key, social[key]);
    if (href) el.href = href;
  });
}

function hydrateInfluencerCards(cards) {
  if (!cards || !cards.length) return;
  cards.forEach(({ idx, type, url }) => {
    const card = document.querySelector(`.influencer__card[data-cms-influencer-idx="${idx}"]`);
    if (!card || !url || !isHttpUrl(url)) return;
    if (type === 'video') {
      const source = card.querySelector('source');
      const video  = card.querySelector('video');
      if (source) { source.src = url; video && video.load(); }
    } else {
      const img = card.querySelector('img');
      if (img) img.src = url;
    }
  });
}

/* ─── Enable Admin Mode ───────────────────────────────────────── */
function enableAdminMode() {
  if (isAdmin) return;
  if (!isAllowedAdmin(auth.currentUser)) {
    showNotification('Admin access is restricted to authorised accounts.', 'error');
    return;
  }
  isAdmin = true;
  sessionStorage.setItem('cms-admin', '1'); // persist across page navigations
  document.body.classList.add('cms-admin');

  // Make content editable
  assignCmsKeys(); // re-run in case DOM changed after hydration
  makeEditable();
  makeSocialEditable();
  makeInfluencerEditable();
  injectAdminBar();
}

/* ─── Remove admin UI and drafts without signing anyone out ───── */
function teardownAdminUI() {
  if (!isAdmin) return;
  isAdmin = false;
  sessionStorage.removeItem('cms-admin');
  document.body.classList.remove('cms-admin');

  document.querySelectorAll('[data-ck]').forEach(el => {
    el.contentEditable = 'false';
    el.style.outline = '';
    el.title = '';
    if (el._cmsDblHandler) {
      el.removeEventListener('dblclick', el._cmsDblHandler);
      delete el._cmsDblHandler;
    }
    if (el.tagName === 'IMG') {
      el.onclick = null;
      el.style.cursor = '';
    }
  });

  document.querySelectorAll('[data-cms-social]').forEach(el => {
    el.style.outline = '';
    el.onclick = null;
  });
  document.querySelectorAll('.cms-inf-overlay').forEach(el => el.remove());

  document.getElementById('cms-admin-bar')?.remove();
  document.getElementById('cms-products-panel')?.remove();

  _dirtyPageData   = {};
  _dirtySocial     = {};
  _dirtyInfluencer = [];
}

/* ─── Exit Admin (explicit, signed-in admin) ─────────────────── */
async function disableAdminMode() {
  if (!isAdmin) return;
  if (!confirm('Exit Admin Mode?\n\nMake sure you clicked "Save Changes" first — unsaved edits will be lost.')) return;
  teardownAdminUI();
  await signOut(auth);
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
}

/* ─── Make text/image editable ───────────────────────────────── */
function makeEditable() {
  document.querySelectorAll('[data-ck]').forEach(el => {
    if (el.tagName === 'IMG') {
      /* ─ Images: click to swap URL ──────────────────────── */
      el.style.outline = '2px dashed rgba(201,168,76,0.7)';
      el.style.cursor  = 'pointer';
      el.title = '📷 Click to change image';
      el.onclick = e => {
        if (!isAdmin) return;
        e.preventDefault(); e.stopPropagation();
        const url = prompt('🖼️ New image URL:', el.src);
        if (url && url.trim() && url.trim() !== el.src) {
          const next = url.trim();
          if (!isHttpUrl(next)) {
            showNotification('Image URL must start with http:// or https://', 'error');
            return;
          }
          el.src = next;
          _dirtyPageData[el.dataset.ck] = next; // mark dirty
        }
      };
      return;
    }

    if (el.tagName === 'A') {
      /*
       * LINKS (<a>): DO NOT set contentEditable — that kills navigation.
       * Single-click navigates normally. Double-click opens a prompt to
       * edit the link text. This keeps CTA buttons and nav fully functional.
       */
      el.style.outline = '1px dashed rgba(201,168,76,0.35)';
      el.title = '✏️ Double-click to edit link text';
      // Use a named fn so we can cleanly remove it on exit
      const dblHandler = e => {
        if (!isAdmin) return;
        e.preventDefault(); e.stopPropagation();
        const cur     = el.textContent.trim();
        const newText = prompt('Edit link text:', cur);
        if (newText !== null && newText.trim() !== cur) {
          el.textContent = newText.trim();
          _dirtyPageData[el.dataset.ck] = newText.trim();
        }
      };
      el.addEventListener('dblclick', dblHandler);
      el._cmsDblHandler = dblHandler; // store ref for cleanup
      return;
    }

    /* ─ Regular text elements ─────────────────────────── */
    el.contentEditable = 'true';
    el.style.outline   = '1px dashed rgba(201,168,76,0.5)';
    el.style.minHeight = '1em';
    el.title = '✏️ Click to edit';
    el.addEventListener('input', () => {
      // Record change immediately so saveAll knows what was actually edited
      _dirtyPageData[el.dataset.ck] = el.innerHTML.trim();
    });
  });
}

function makeSocialEditable() {
  const labels = {
    call:      'Phone number (e.g. +919876543210)',
    whatsapp:  'WhatsApp number (e.g. 919876543210)',
    instagram: 'Instagram URL',
    email:     'Email address',
    facebook:  'Facebook URL'
  };
  document.querySelectorAll('[data-cms-social]').forEach(el => {
    el.style.outline = '2px dashed rgba(201,168,76,0.7)';
    const key = el.dataset.cmsSocial;
    el.onclick = e => {
      if (!isAdmin) return;
      e.preventDefault(); e.stopPropagation();
      const cur = (el.href && !el.href.endsWith('#')) ? el.href : '';
      const val = prompt(`Set ${labels[key] || key}:`, cur);
      if (val === null) return;
      const t = val.trim();
      let href;
      if (key === 'call')          href = t.startsWith('tel:')     ? t : 'tel:' + t;
      else if (key === 'whatsapp') href = t.startsWith('https://') ? t : 'https://wa.me/' + t.replace(/\D/g,'');
      else if (key === 'email')    href = t.startsWith('mailto:')  ? t : 'mailto:' + t;
      else                         href = t;
      if (!safeSocialHref(key, href)) {
        showNotification('Enter a valid ' + (labels[key] || key), 'error');
        return;
      }
      el.href = href;
      _dirtySocial[key] = href; // mark dirty
    };
  });
}

/* ─── Influencer section editing ──────────────────────────────── */
function makeInfluencerEditable() {
  document.querySelectorAll('.influencer__card').forEach(card => {
    card.querySelector('.cms-inf-overlay')?.remove();

    const hasVideo = !!card.querySelector('video');
    const overlay  = document.createElement('div');
    overlay.className = 'cms-inf-overlay';
    overlay.innerHTML = `<span>${hasVideo ? '📹 Change Video' : '📷 Change Image'}</span>`;

    const curPos = getComputedStyle(card).position;
    if (curPos === 'static') card.style.position = 'relative';
    card.appendChild(overlay);

    overlay.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      const cardIdx = parseInt(card.dataset.cmsInfluencerIdx ?? -1);

      if (hasVideo) {
        const video  = card.querySelector('video');
        const source = card.querySelector('source');
        const cur    = source ? source.src : '';
        const url    = prompt('📹 Video URL (MP4):', cur);
        if (url && url.trim()) {
          const next = url.trim();
          if (!isHttpUrl(next)) {
            showNotification('Video URL must start with http:// or https://', 'error');
            return;
          }
          if (source) { source.src = next; }
          else {
            const s = document.createElement('source');
            s.src = next; s.type = 'video/mp4';
            video.appendChild(s);
          }
          video.load(); video.play().catch(() => {});
          // Mark dirty
          if (cardIdx >= 0) {
            _dirtyInfluencer = _dirtyInfluencer.filter(c => c.idx !== cardIdx);
            _dirtyInfluencer.push({ idx: cardIdx, type: 'video', url: next });
          }
        }
      } else {
        const img = card.querySelector('img');
        const cur = img ? img.src : '';
        const url = prompt('📷 Image URL:', cur);
        if (url && url.trim() && img) {
          const next = url.trim();
          if (!isHttpUrl(next)) {
            showNotification('Image URL must start with http:// or https://', 'error');
            return;
          }
          img.src = next;
          // Mark dirty
          if (cardIdx >= 0) {
            _dirtyInfluencer = _dirtyInfluencer.filter(c => c.idx !== cardIdx);
            _dirtyInfluencer.push({ idx: cardIdx, type: 'image', url: next });
          }
        }
      }
    });
  });
}

/* ─── Admin Bar ───────────────────────────────────────────────── */
function injectAdminBar() {
  if (document.getElementById('cms-admin-bar')) return;

  const bar = document.createElement('div');
  bar.id = 'cms-admin-bar';
  bar.innerHTML = `
    <div class="cms-bar__left">
      <span class="cms-bar__dot"></span>
      <span class="cms-bar__label">Admin Mode</span>
    </div>
    <div class="cms-bar__center">
      <button class="cms-bar__btn" id="cms-products-btn">🛍 Products</button>
      ${IS_PDP ? '<button class="cms-bar__btn" id="cms-edit-pdp-btn">✏️ Edit This Product</button>' : ''}
    </div>
    <div class="cms-bar__right">
      <button class="cms-bar__btn cms-bar__btn--save" id="cms-save-btn">Save Changes</button>
      <button class="cms-bar__btn cms-bar__btn--exit" id="cms-exit-btn">Exit Admin</button>
    </div>
  `;
  document.body.appendChild(bar);

  document.getElementById('cms-save-btn').onclick    = saveAll;
  document.getElementById('cms-exit-btn').onclick    = disableAdminMode;
  document.getElementById('cms-products-btn').onclick = openProductsPanel;

  if (IS_PDP) {
    const pid = new URLSearchParams(location.search).get('id');
    if (pid) document.getElementById('cms-edit-pdp-btn').onclick = () => openProductModalById(pid);
  }
}

/* ─── Save — ONLY dirty changes, always merge:true ───────────── */
async function saveAll() {
  const btn = document.getElementById('cms-save-btn');

  // Snapshot the edits included in this save; anything changed during the
  // write stays dirty and is not silently discarded.
  const pageSnapshot       = { ..._dirtyPageData };
  const socialSnapshot     = { ..._dirtySocial };
  const influencerSnapshot = _dirtyInfluencer.slice();

  const hasPage       = Object.keys(pageSnapshot).length > 0;
  const hasSocial     = Object.keys(socialSnapshot).length > 0;
  const hasInfluencer = influencerSnapshot.length > 0;

  if (!hasPage && !hasSocial && !hasInfluencer) {
    showNotification('Nothing to save — make an edit first.', 'info');
    return;
  }

  btn.textContent = 'Saving…'; btn.disabled = true;
  let pageUpdate = null;
  try {
    // Page content and social links commit atomically; influencer cards are
    // merged against the latest stored array inside the same transaction.
    await runTransaction(db, async (tx) => {
      const needsPage = hasPage || hasInfluencer;
      const pageRef   = needsPage ? doc(db, 'siteContent', PAGE_SLUG) : null;
      const mainRef   = hasSocial ? doc(db, 'siteContent', 'main') : null;

      // Firestore transactions require all reads before any writes
      const pageSnap = pageRef ? await tx.get(pageRef) : null;
      const mainSnap = mainRef ? await tx.get(mainRef) : null;

      if (pageRef) {
        const existing = pageSnap.exists() && Array.isArray(pageSnap.data().influencerCards)
          ? pageSnap.data().influencerCards
          : [];

        pageUpdate = { ...pageSnapshot };
        if (hasInfluencer) {
          const merged = [...existing];
          influencerSnapshot.forEach(({ idx, type, url }) => {
            const i = merged.findIndex(c => c.idx === idx);
            if (i >= 0) merged[i] = { idx, type, url };
            else merged.push({ idx, type, url });
          });
          pageUpdate.influencerCards = merged;
        }
        tx.set(pageRef, pageUpdate, { merge: true });
      }

      if (mainRef) {
        const existingSocial = mainSnap.exists() ? (mainSnap.data().social || {}) : {};
        tx.set(mainRef, { social: { ...existingSocial, ...socialSnapshot } }, { merge: true });
      }
    });

    /* ── Acknowledge only the submitted snapshot ──────────── */
    Object.keys(pageSnapshot).forEach(key => {
      if (_dirtyPageData[key] === pageSnapshot[key]) delete _dirtyPageData[key];
    });
    Object.keys(socialSnapshot).forEach(key => {
      if (_dirtySocial[key] === socialSnapshot[key]) delete _dirtySocial[key];
    });
    _dirtyInfluencer = _dirtyInfluencer.filter(current =>
      !influencerSnapshot.some(saved =>
        saved.idx === current.idx && saved.type === current.type && saved.url === current.url)
    );

    if (pageUpdate) {
      Object.assign(cmsData, pageSnapshot);
      if (pageUpdate.influencerCards) cmsData.influencerCards = pageUpdate.influencerCards;
    }

    // Verifying is separate: a failed read must not be reported as a failed write
    let verificationError = null;
    try {
      if (pageUpdate) {
        const persisted = await getDoc(doc(db, 'siteContent', PAGE_SLUG));
        const persistedData = persisted.exists() ? persisted.data() : {};
        const unverified = Object.keys(pageUpdate).filter(key => {
          if (key === 'influencerCards') return false;
          return persistedData[key] !== pageUpdate[key];
        });
        if (unverified.length) verificationError = 'Page content could not be verified';
      }
      if (hasSocial) {
        const mainCheck = await getDoc(doc(db, 'siteContent', 'main'));
        const savedSocial = mainCheck.exists() ? (mainCheck.data().social || {}) : {};
        const badSocial = Object.keys(socialSnapshot).filter(key => savedSocial[key] !== socialSnapshot[key]);
        if (badSocial.length) verificationError = verificationError || 'Social links could not be verified';
      }
    } catch (verifyErr) {
      verificationError = verifyErr.message;
    }

    showNotification(
      verificationError
        ? 'Changes saved, but verification failed — reload to confirm.'
        : '✓ Changes saved — live for all visitors!',
      verificationError ? 'info' : 'success'
    );
  } catch (e) {
    showNotification('✗ Save failed: ' + e.message, 'error');
  } finally {
    btn.textContent = 'Save Changes'; btn.disabled = false;
  }
}



/* ─── Products Panel ──────────────────────────────────────────── */
async function openProductsPanel() {
  document.getElementById('cms-products-panel')?.remove();

  const panel = document.createElement('div');
  panel.id = 'cms-products-panel';
  panel.className = 'cms-panel';
  panel.innerHTML = `
    <div class="cms-panel__header">
      <h2 class="cms-panel__title">Products</h2>
      <button class="cms-panel__close" id="cms-products-close">✕</button>
    </div>
    <div class="cms-panel__tabs" id="cms-product-tabs">
      <button class="cms-tab ${_activeTab==='all'?'active':''}" data-cat="all">All</button>
      <button class="cms-tab ${_activeTab==='featured'?'active':''}" data-cat="featured">⭐ Featured</button>
      ${CATEGORIES.map(c => `<button class="cms-tab ${_activeTab===c?'active':''}" data-cat="${c}">${c[0].toUpperCase()+c.slice(1)}</button>`).join('')}
    </div>
    <div class="cms-panel__body">
      <button class="cms-panel__add-btn" id="cms-add-product-btn">+ Add New Product</button>
      <div id="cms-products-list"><p class="cms-loading">Loading…</p></div>
    </div>
  `;
  document.body.appendChild(panel);

  panel.querySelector('#cms-products-close').onclick = () => panel.remove();
  panel.querySelector('#cms-add-product-btn').onclick = () => openProductModal(null);
  panel.querySelector('#cms-product-tabs').addEventListener('click', e => {
    const btn = e.target.closest('.cms-tab');
    if (!btn) return;
    panel.querySelectorAll('.cms-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _activeTab = btn.dataset.cat;
    loadProductsList(_activeTab);
  });

  await loadProductsList(_activeTab);
}

async function loadProductsList(catFilter = 'all') {
  const listEl = document.getElementById('cms-products-list');
  if (!listEl) return;
  listEl.innerHTML = '<p class="cms-loading">Loading…</p>';
  try {
    const snap = await getDocs(collection(db, 'products'));
    let products = [];
    snap.forEach(d => products.push({ id: d.id, ...d.data() }));

    if (catFilter === 'featured') products = products.filter(p => p.featured);
    else if (catFilter !== 'all') products = products.filter(p => p.category === catFilter);

    if (!products.length) {
      listEl.innerHTML = `<p class="cms-empty">No ${catFilter === 'all' ? '' : catFilter + ' '}products found.</p>`;
      return;
    }
    listEl.innerHTML = '';
    products.forEach(p => {
      const card = document.createElement('div');
      card.className = 'cms-product-card';
      card.innerHTML = `
        <img src="${p.images?.[0] || 'logo.png'}" alt="${p.name}" class="cms-product-card__img" onerror="this.onerror=null;this.src='logo.png'" />
        <div class="cms-product-card__info">
          <div class="cms-product-card__name">${p.name || 'Untitled'}</div>
          <div class="cms-product-card__meta">
            ${(p.category||'').charAt(0).toUpperCase()+(p.category||'—').slice(1)}
            · ₹${(p.prices?.IN||0).toLocaleString('en-IN')}
            ${p.featured ? ' · <span style="color:#c9a84c">⭐ Featured</span>' : ''}
          </div>
        </div>
        <div class="cms-product-card__actions">
          <button class="cms-pca cms-pca--feat ${p.featured?'on':''}" title="${p.featured?'Remove from Featured':'Add to Featured'}">${p.featured?'⭐':'☆'}</button>
          <button class="cms-pca cms-pca--edit">Edit</button>
          <button class="cms-pca cms-pca--del">Del</button>
        </div>
      `;
      card.querySelector('.cms-pca--feat').onclick = () => toggleFeatured(p.id, !p.featured);
      card.querySelector('.cms-pca--edit').onclick = () => openProductModal(p.id, p);
      card.querySelector('.cms-pca--del').onclick  = () => deleteProduct(p.id, p.name);
      listEl.appendChild(card);
    });
  } catch (e) {
    listEl.innerHTML = `<p style="color:red;font-size:.82rem">Error: ${e.message}</p>`;
  }
}

async function toggleFeatured(id, featured) {
  try {
    await updateDoc(doc(db, 'products', id), { featured });
    await loadProductsList(_activeTab);
    showNotification(featured ? '⭐ Added to Featured' : '☆ Removed from Featured', 'success');
  } catch (e) { showNotification('✗ ' + e.message, 'error'); }
}

/* ─── Product Modal ───────────────────────────────────────────── */
function openProductModal(id, data = {}) {
  document.getElementById('cms-product-modal')?.remove();
  const prices = data.prices || {};
  const images = data.images || [];
  let createRef = null; // stable ID across retries of the Create flow

  const modal = document.createElement('div');
  modal.id = 'cms-product-modal';
  modal.className = 'cms-modal-overlay';
  modal.innerHTML = `
    <div class="cms-modal">
      <div class="cms-modal__header">
        <h3 class="cms-modal__title">${id ? 'Edit Product' : 'Add New Product'}</h3>
        <button class="cms-modal__close" id="cms-modal-close">✕</button>
      </div>
      <div class="cms-modal__body">
        <div class="cms-form-row">
          <div class="cms-form-field">
            <label>Product Name *</label>
            <input type="text" id="prd-name" value="${esc(data.name)}" placeholder="e.g. Solitaire Ring" />
          </div>
          <div class="cms-form-field">
            <label>Category *</label>
            <select id="prd-cat">
              ${CATEGORIES.map(c => `<option value="${c}" ${data.category===c?'selected':''}>${c[0].toUpperCase()+c.slice(1)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="cms-form-row">
          <div class="cms-form-field">
            <label>Subtitle</label>
            <input type="text" id="prd-subtitle" value="${esc(data.subtitle)}" placeholder="e.g. Crafted in 18K gold" />
          </div>
          <div class="cms-form-field">
            <label>Badge</label>
            <input type="text" id="prd-badge" value="${esc(data.badge)||'new'}" placeholder="new / limited edition" />
          </div>
        </div>
        <div class="cms-form-field">
          <label>Description</label>
          <textarea id="prd-desc" rows="3">${esc(data.description)}</textarea>
        </div>
        <div class="cms-form-section-title">Homepage Featured Carousel</div>
        <label class="cms-featured-toggle">
          <input type="checkbox" id="prd-featured" ${data.featured?'checked':''} />
          <span>Show in homepage featured carousel</span>
        </label>
        <div class="cms-form-section-title">
          Images (URL) — Image 1 &amp; 2: shop card. Images 3–5: product detail gallery.
        </div>
        ${[0,1,2,3,4].map(i => `
          <div class="cms-form-field">
            <label>Image ${i+1}${i<2?' *':' (optional)'}</label>
            <input type="url" id="prd-img-${i}" value="${esc(images[i])}" placeholder="https://..." />
            <div class="cms-img-preview${images[i] ? ' is-visible' : ''}" id="prd-img-preview-${i}">
              ${images[i] ? `<img src="${esc(images[i])}" alt="Preview ${i+1}" />` : ''}
            </div>
          </div>
        `).join('')}
        <div class="cms-form-row">
          <div class="cms-form-field">
            <label>Stock Status</label>
            <select id="prd-stock">
              <option value="in_stock"    ${(data.stock?.status||'in_stock')==='in_stock'?'selected':''}>In Stock</option>
              <option value="out_of_stock" ${data.stock?.status==='out_of_stock'?'selected':''}>Out of Stock</option>
              <option value="coming_soon"  ${data.stock?.status==='coming_soon'?'selected':''}>Coming Soon</option>
            </select>
          </div>
          <div class="cms-form-field">
            <label>Quantity</label>
            <input type="number" id="prd-qty" value="${data.stock?.qty ?? 50}" min="0" />
          </div>
        </div>
        <div class="cms-form-section-title">Price (INR)</div>
        <div class="cms-form-field">
          <label>Price in ₹ *</label>
          <input type="number" id="prd-price-IN" value="${prices.IN ?? ''}" placeholder="0" min="0" />
        </div>
        <p style="font-size:.68rem;color:#999;margin:0">This portfolio edition displays INR only. Other stored currency values are left untouched.</p>
        <div class="cms-form-section-title">Reviews &amp; Rating</div>
        <div class="cms-form-row">
          <div class="cms-form-field">
            <label>Average Stars (1–5)</label>
            <input type="number" id="prd-avg-stars" value="${data.avgStars ?? 5}" min="1" max="5" step="0.1" />
          </div>
          <div class="cms-form-field">
            <label>Total Review Count</label>
            <input type="number" id="prd-review-count" value="${data.reviewCount ?? 0}" min="0" />
          </div>
        </div>
      </div>
      <div class="cms-modal__footer">
        <button class="cms-btn cms-btn--ghost" id="cms-modal-cancel">Cancel</button>
        <button class="cms-btn cms-btn--primary" id="cms-modal-save">${id ? 'Update Product' : 'Create Product'}</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  /* Image URL previews + validation */
  [0,1,2,3,4].forEach(i => {
    const input = document.getElementById(`prd-img-${i}`);
    const box   = document.getElementById(`prd-img-preview-${i}`);
    if (!input || !box) return;
    const update = () => {
      const value = input.value.trim();
      box.classList.remove('is-invalid');
      box.innerHTML = '';
      if (!value) { box.classList.remove('is-visible'); return; }
      box.classList.add('is-visible');
      if (!isHttpUrl(value)) {
        box.classList.add('is-invalid');
        box.textContent = 'Enter a valid http(s) image URL';
        return;
      }
      const img = document.createElement('img');
      img.src = value;
      img.alt = 'Preview ' + (i + 1);
      img.onerror = () => {
        box.classList.add('is-invalid');
        box.innerHTML = '';
        box.textContent = 'Image could not be loaded';
      };
      box.appendChild(img);
    };
    input.addEventListener('input', update);
    update();
  });

  modal.querySelector('#cms-modal-close').onclick  = () => modal.remove();
  modal.querySelector('#cms-modal-cancel').onclick = () => modal.remove();

  modal.querySelector('#cms-modal-save').onclick = async () => {
    const btn  = modal.querySelector('#cms-modal-save');
    const name = document.getElementById('prd-name').value.trim();
    if (!name) { showNotification('Product name is required', 'error'); return; }
    const imageValues = [0,1,2,3,4]
      .map(i => (document.getElementById(`prd-img-${i}`)?.value || '').trim())
      .filter(Boolean);
    if (!imageValues.length) {
      showNotification('Add at least one image URL', 'error'); return;
    }
    const badImage = imageValues.find(v => !isHttpUrl(v));
    if (badImage) {
      showNotification('Image URLs must start with http:// or https://', 'error'); return;
    }
    const inrPrice = parseFloat(document.getElementById('prd-price-IN')?.value);
    if (isNaN(inrPrice) || inrPrice < 0) {
      showNotification('Enter a valid INR price', 'error'); return;
    }
    btn.disabled = true; btn.textContent = 'Saving…';

    const productData = {
      name,
      category:    document.getElementById('prd-cat').value,
      subtitle:    document.getElementById('prd-subtitle').value.trim(),
      badge:       document.getElementById('prd-badge').value.trim(),
      description: document.getElementById('prd-desc').value.trim(),
      featured:    document.getElementById('prd-featured').checked,
      images:      imageValues,
      stock: {
        status: document.getElementById('prd-stock').value,
        qty:    parseInt(document.getElementById('prd-qty').value) || 0,
      },
      avgStars:    parseFloat(document.getElementById('prd-avg-stars')?.value)   || 5,
      reviewCount: parseInt(document.getElementById('prd-review-count')?.value) || 0,
      updatedAt: serverTimestamp(),
    };

    let productRef;
    try {
      if (id) {
        // Update only this product's fields; never recreate a deleted document
        productRef = doc(db, 'products', id);
        await updateDoc(productRef, { ...productData, 'prices.IN': inrPrice });
      } else {
        createRef = createRef || doc(collection(db, 'products'));
        await setDoc(createRef, { ...productData, prices: { IN: inrPrice }, createdAt: serverTimestamp() });
        productRef = createRef;
      }
    } catch (writeErr) {
      showNotification('✗ Error: ' + writeErr.message, 'error');
      btn.disabled = false; btn.textContent = id ? 'Update Product' : 'Create Product';
      return;
    }

    // The write succeeded; verification is a separate, non-fatal check
    modal.remove();
    await loadProductsList(_activeTab);
    showNotification('✓ Product saved!', 'success');
    try {
      const savedProduct = await getDoc(productRef);
      if (!savedProduct.exists() || savedProduct.data().name !== name) {
        throw new Error('verification mismatch');
      }
    } catch (verifyErr) {
      showNotification('Product saved — reload to confirm the latest values.', 'info');
    }
  };
}

async function openProductModalById(productId) {
  try {
    const snap = await getDoc(doc(db, 'products', productId));
    if (snap.exists()) openProductModal(snap.id, snap.data());
    else showNotification('Product not found in Firestore', 'error');
  } catch (e) { showNotification('✗ ' + e.message, 'error'); }
}


async function deleteProduct(id, name) {
  if (!confirm(`Delete "${name}"?\nThis cannot be undone.`)) return;
  try {
    await deleteDoc(doc(db, 'products', id));
    await loadProductsList(_activeTab);
    showNotification('✓ Product deleted.', 'success');
  } catch (e) { showNotification('✗ Error: ' + e.message, 'error'); }
}

/* ─── Login Modal ─────────────────────────────────────────────── */
function showLoginModal(initialError) {
  if (document.getElementById('cms-login-modal')) return;
  const modal = document.createElement('div');
  modal.id = 'cms-login-modal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:999999;display:flex;align-items:center;justify-content:center;font-family:Inter,sans-serif;';
  modal.innerHTML = `
    <div style="background:#fff;padding:2.5rem;border-radius:16px;width:100%;max-width:380px;box-shadow:0 20px 60px rgba(0,0,0,.3)">
      <h2 style="font-family:'Cormorant Garamond',serif;font-size:2rem;font-weight:400;margin:0 0 .4rem;color:#111;text-align:center">Admin Login</h2>
      <p style="font-size:.76rem;color:#aaa;text-align:center;margin:0 0 1.5rem">Alfaaz Content Management</p>
      <p id="cms-login-err" style="color:#c0392b;font-size:.8rem;margin-bottom:1rem;display:none;background:#fef0ee;border-radius:8px;padding:.5rem .8rem"></p>
      <input type="email"    id="cms-email" placeholder="Admin email"
        style="width:100%;padding:.8rem 1rem;margin-bottom:.75rem;border:1.5px solid #ddd;border-radius:10px;font-size:.9rem;box-sizing:border-box" />
      <input type="password" id="cms-pass"  placeholder="Password"
        style="width:100%;padding:.8rem 1rem;margin-bottom:1.25rem;border:1.5px solid #ddd;border-radius:10px;font-size:.9rem;box-sizing:border-box" />
      <button id="cms-login-btn"
        style="width:100%;background:#111;color:#fff;padding:.9rem;border:none;border-radius:9999px;font-size:.8rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;cursor:pointer">
        Log In
      </button>
      <button id="cms-login-cancel"
        style="width:100%;background:none;border:none;color:#888;padding:.8rem;margin-top:.5rem;cursor:pointer;font-size:.82rem">
        Cancel
      </button>
    </div>
  `;
  document.body.appendChild(modal);
  const errEl = modal.querySelector('#cms-login-err');
  if (initialError) {
    errEl.textContent = initialError;
    errEl.style.display = 'block';
  }
  modal.querySelector('#cms-login-btn').onclick = async () => {
    errEl.style.display = 'none';
    const btn = modal.querySelector('#cms-login-btn');
    btn.textContent = 'Logging in…'; btn.disabled = true;
    try {
      await signInWithEmailAndPassword(auth,
        modal.querySelector('#cms-email').value.trim(),
        modal.querySelector('#cms-pass').value);
      if (!isAllowedAdmin(auth.currentUser)) {
        errEl.textContent = 'This account is not authorised for admin access.';
        errEl.style.display = 'block';
        btn.textContent = 'Log In'; btn.disabled = false;
        return;
      }
      modal.remove();
      // onAuthStateChanged fires → enableAdminMode()
    } catch (e) {
      errEl.textContent = 'Login failed. Check your email and password.';
      errEl.style.display = 'block';
      btn.textContent = 'Log In'; btn.disabled = false;
    }
  };
  modal.querySelector('#cms-login-cancel').onclick = () => {
    modal.remove();
    history.replaceState(null, '', location.pathname + location.search);
  };
  modal.querySelector('#cms-pass').onkeydown = e => {
    if (e.key === 'Enter') modal.querySelector('#cms-login-btn').click();
  };
}

/* ─── Notification toast ─────────────────────────────────────── */
function showNotification(msg, type = 'success') {
  const bg = { success:'#111', error:'#c0392b', info:'#1a73e8' }[type] || '#111';
  const n  = document.createElement('div');
  n.style.cssText = `position:fixed;bottom:90px;left:50%;transform:translateX(-50%);background:${bg};color:#fff;padding:.75rem 1.5rem;border-radius:9999px;font-size:.82rem;font-weight:600;letter-spacing:.04em;z-index:999999;white-space:nowrap;pointer-events:none;box-shadow:0 4px 16px rgba(0,0,0,.2)`;
  n.textContent = msg;
  document.body.appendChild(n);
  setTimeout(() => n.remove(), 3500);
}

/* ─── Helpers ─────────────────────────────────────────────────── */
function esc(s) { return (s || '').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }

/* ─── CSS ─────────────────────────────────────────────────────── */
const style = document.createElement('style');
style.textContent = `
body.cms-admin { padding-bottom: 62px !important; }

/* Edit outlines */
body.cms-admin [data-ck]:not(img) { cursor:text; transition:outline .15s; }
body.cms-admin [data-ck]:not(img):hover { outline:2px solid rgba(201,168,76,0.8) !important; }
body.cms-admin [data-cms-social] { cursor:pointer; }

/* Admin Bar */
#cms-admin-bar {
  position:fixed; bottom:0; left:0; right:0; z-index:99999;
  background:#111; color:#fff;
  display:flex; align-items:center; justify-content:space-between;
  padding:.7rem 1.25rem; gap:.75rem;
  box-shadow:0 -4px 24px rgba(0,0,0,.35);
  font-family:Inter,sans-serif;
  height:54px; box-sizing:border-box;
}
.cms-bar__left  { display:flex; align-items:center; gap:.5rem; flex-shrink:0; }
.cms-bar__center{ display:flex; align-items:center; gap:.4rem; }
.cms-bar__right { display:flex; align-items:center; gap:.4rem; flex-shrink:0; }
.cms-bar__dot   { width:8px; height:8px; border-radius:50%; background:#c9a84c; animation:cmsPulse 2s infinite; }
.cms-bar__label { font-size:.72rem; font-weight:700; letter-spacing:.1em; text-transform:uppercase; color:#c9a84c; }
@keyframes cmsPulse { 0%,100%{opacity:1} 50%{opacity:.35} }
.cms-bar__btn {
  background:rgba(255,255,255,.1); color:#fff;
  border:1px solid rgba(255,255,255,.2); padding:.45rem .9rem; border-radius:9999px;
  font-family:Inter,sans-serif; font-size:.72rem; font-weight:600; letter-spacing:.07em;
  text-transform:uppercase; cursor:pointer; text-decoration:none; transition:background .2s; white-space:nowrap;
}
.cms-bar__btn:hover { background:rgba(255,255,255,.2); color:#fff; }
.cms-bar__btn--save { background:#c9a84c; border-color:#c9a84c; color:#111; }
.cms-bar__btn--save:hover { background:#b8963e; }
.cms-bar__btn--exit { border-color:rgba(255,80,80,.4); color:#ff7070; }
.cms-bar__btn--exit:hover { background:rgba(255,80,80,.15); }

/* Products Panel */
.cms-panel {
  position:fixed; top:0; right:0; bottom:54px; width:500px; max-width:100vw;
  background:#fff; z-index:99998;
  box-shadow:-8px 0 40px rgba(0,0,0,.18);
  display:flex; flex-direction:column;
  animation:cmsPanelIn .3s cubic-bezier(.25,.46,.45,.94);
  font-family:Inter,sans-serif;
}
@keyframes cmsPanelIn { from{transform:translateX(100%)} to{transform:translateX(0)} }
.cms-panel__header { display:flex; align-items:center; justify-content:space-between; padding:1.1rem 1.4rem; border-bottom:1px solid rgba(0,0,0,.08); flex-shrink:0; }
.cms-panel__title  { font-family:'Cormorant Garamond',serif; font-size:1.55rem; font-weight:400; color:#111; margin:0; }
.cms-panel__close  { background:none; border:none; font-size:1.1rem; cursor:pointer; color:#888; padding:.3rem; border-radius:50%; transition:background .2s; }
.cms-panel__close:hover { background:#f0efea; }

/* Category Tabs — wrap so nothing is cut off */
.cms-panel__tabs {
  display:flex; flex-wrap:wrap; gap:.3rem;
  padding:.75rem 1.4rem; border-bottom:1px solid rgba(0,0,0,.06); flex-shrink:0;
}
.cms-tab {
  background:#f7f5f0; border:none; border-radius:9999px;
  padding:.35rem .8rem; font-family:Inter,sans-serif;
  font-size:.72rem; font-weight:600; color:#777;
  cursor:pointer; white-space:nowrap; transition:all .2s;
}
.cms-tab.active,.cms-tab:hover { background:#111; color:#fff; }

.cms-panel__body    { flex:1; overflow-y:auto; padding:1.1rem 1.4rem; }
.cms-panel__add-btn {
  display:block; width:100%; padding:.75rem; background:#f7f5f0;
  border:1.5px dashed #ccc; border-radius:10px;
  font-size:.8rem; font-weight:600; font-family:Inter,sans-serif;
  color:#555; cursor:pointer; text-align:center; margin-bottom:1rem;
  transition:border-color .2s,color .2s;
}
.cms-panel__add-btn:hover { border-color:#111; color:#111; }

/* Product cards */
.cms-product-card { display:flex; align-items:center; gap:.75rem; padding:.8rem 0; border-bottom:1px solid rgba(0,0,0,.06); }
.cms-product-card__img  { width:52px; height:52px; border-radius:8px; object-fit:cover; background:#f0efea; flex-shrink:0; }
.cms-img-preview { display:none; margin-top:.4rem; width:120px; aspect-ratio:4/5; border-radius:8px; overflow:hidden; background:#f7f5f0; border:1px solid rgba(0,0,0,.1); font-size:.68rem; color:#c0392b; align-items:center; justify-content:center; text-align:center; }
.cms-img-preview.is-visible { display:flex; }
.cms-img-preview img { width:100%; height:100%; object-fit:cover; display:block; }
.cms-img-preview.is-invalid { border-color:#c0392b; padding:.5rem; }
.cms-product-card__info { flex:1; min-width:0; }
.cms-product-card__name { font-size:.86rem; font-weight:600; color:#111; }
.cms-product-card__meta { font-size:.74rem; color:#888; margin-top:.15rem; }
.cms-product-card__actions { display:flex; gap:.35rem; flex-shrink:0; }
.cms-pca { padding:.32rem .65rem; border-radius:9999px; font-size:.7rem; font-weight:600; cursor:pointer; border:1px solid transparent; transition:all .2s; font-family:Inter,sans-serif; }
.cms-pca--feat { background:#f7f5f0; color:#888; border-color:#e8e4dc; }
.cms-pca--feat.on { background:#fff8e7; color:#c9a84c; border-color:#c9a84c; }
.cms-pca--feat:hover { border-color:#c9a84c; }
.cms-pca--edit { background:#111; color:#fff; }
.cms-pca--edit:hover { background:#333; }
.cms-pca--del  { background:#fef0ee; color:#c0392b; }
.cms-pca--del:hover { background:#fde0dd; }
.cms-loading { color:#aaa; font-size:.82rem; }
.cms-empty   { color:#aaa; font-size:.82rem; margin-top:.5rem; }

/* Product Modal */
.cms-modal-overlay { position:fixed; inset:0; background:rgba(0,0,0,.65); z-index:999999; display:flex; align-items:center; justify-content:center; padding:1rem; font-family:Inter,sans-serif; }
.cms-modal { background:#fff; border-radius:16px; width:100%; max-width:640px; max-height:92vh; display:flex; flex-direction:column; box-shadow:0 24px 64px rgba(0,0,0,.28); }
.cms-modal__header { display:flex; align-items:center; justify-content:space-between; padding:1.2rem 1.5rem; border-bottom:1px solid rgba(0,0,0,.08); flex-shrink:0; }
.cms-modal__title  { font-family:'Cormorant Garamond',serif; font-size:1.5rem; font-weight:400; color:#111; margin:0; }
.cms-modal__close  { background:none; border:none; font-size:1.1rem; cursor:pointer; color:#888; padding:.3rem; border-radius:50%; }
.cms-modal__body   { flex:1; overflow-y:auto; padding:1.4rem 1.5rem; display:flex; flex-direction:column; gap:.85rem; }
.cms-modal__footer { display:flex; gap:.75rem; justify-content:flex-end; padding:1.1rem 1.5rem; border-top:1px solid rgba(0,0,0,.08); flex-shrink:0; }

/* Forms */
.cms-form-row   { display:grid; grid-template-columns:1fr 1fr; gap:.75rem; }
.cms-form-field { display:flex; flex-direction:column; gap:.3rem; }
.cms-form-field label { font-size:.7rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:#888; }
.cms-form-field input,.cms-form-field select,.cms-form-field textarea {
  border:1.5px solid rgba(0,0,0,.14); border-radius:9px;
  padding:.6rem .9rem; font-size:.87rem; font-family:inherit; color:#111;
  background:#fafaf8; transition:border-color .2s; outline:none;
}
.cms-form-field input:focus,.cms-form-field select:focus,.cms-form-field textarea:focus { border-color:#111; background:#fff; }
.cms-form-field textarea { resize:vertical; }
.cms-form-section-title { font-size:.7rem; font-weight:700; letter-spacing:.1em; text-transform:uppercase; color:#bbb; padding:.35rem 0; border-bottom:1px solid rgba(0,0,0,.06); }
.cms-featured-toggle { display:flex; align-items:center; gap:.6rem; cursor:pointer; font-size:.85rem; color:#444; padding:.35rem 0; }
.cms-featured-toggle input { width:16px; height:16px; cursor:pointer; accent-color:#c9a84c; }
.cms-prices-grid { display:grid; grid-template-columns:1fr 1fr; gap:.5rem; }
.cms-price-row   { display:flex; flex-direction:column; gap:.28rem; }
.cms-price-row label { font-size:.72rem; color:#666; }
.cms-price-input-wrap { display:flex; align-items:center; border:1.5px solid rgba(0,0,0,.14); border-radius:8px; overflow:hidden; background:#fafaf8; }
.cms-price-symbol { padding:.48rem .6rem; font-size:.8rem; color:#888; background:#f0efea; border-right:1px solid rgba(0,0,0,.1); flex-shrink:0; }
.cms-price-input-wrap input { border:none; border-radius:0; padding:.48rem .65rem; background:transparent; width:100%; font-size:.84rem; outline:none; }
.cms-review-row { background:#f7f5f0; border-radius:10px; padding:.75rem; margin-bottom:.45rem; position:relative; }
.cms-review-row__delete { position:absolute; top:.5rem; right:.5rem; background:none; border:none; color:#bbb; cursor:pointer; font-size:.85rem; }
.cms-review-row__delete:hover { color:#c0392b; }
.cms-btn { padding:.65rem 1.25rem; border-radius:9999px; font-size:.74rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; cursor:pointer; border:none; font-family:Inter,sans-serif; transition:background .2s; }
.cms-btn--primary { background:#111; color:#fff; }
.cms-btn--primary:hover { background:#333; }
.cms-btn--ghost { background:none; border:1.5px solid rgba(0,0,0,.14); color:#666; }
.cms-btn--ghost:hover { border-color:#111; color:#111; }

/* Influencer card overlay */
.cms-inf-overlay {
  position:absolute; inset:0;
  display:flex; align-items:center; justify-content:center;
  background:rgba(0,0,0,.0); opacity:0;
  transition:opacity .25s, background .25s;
  cursor:pointer; z-index:10; border-radius:inherit;
}
body.cms-admin .influencer__card:hover .cms-inf-overlay {
  opacity:1; background:rgba(0,0,0,.4);
}
.cms-inf-overlay span {
  background:#111; color:#fff;
  padding:.45rem 1rem; border-radius:9999px;
  font-family:Inter,sans-serif; font-size:.72rem; font-weight:700; letter-spacing:.05em;
  pointer-events:none;
}
`;
document.head.appendChild(style);

/* ─── Start ───────────────────────────────────────────────────── */
boot();

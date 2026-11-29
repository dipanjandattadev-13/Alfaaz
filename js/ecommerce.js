/**
 * ecommerce.js — Alfaaz cart and demonstration checkout.
 * Cart persists in localStorage. No payments are processed and no
 * card/UPI details are collected; orders are simulated locally.
 */

(function () {
  'use strict';

  /* ─── Delivery fee (INR) ────────────────────────────────────── */
  var FREE_DELIVERY_THRESHOLD = 50000;
  var DELIVERY_FEE = 999;

  function calcDeliveryFee(totalInr) {
    return totalInr >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
  }

  /* ─── Cart State ────────────────────────────────────────────── */
  function getCart() {
    try { return JSON.parse(localStorage.getItem('alfaaz_cart')) || []; }
    catch (e) { return []; }
  }

  function saveCart(cart) {
    try {
      localStorage.setItem('alfaaz_cart', JSON.stringify(cart));
    } catch (e) {
      showToast('Could not save your cart — browser storage is unavailable.');
      return false;
    }
    updateAllCartIcons();
    window.dispatchEvent(new CustomEvent('alfaaz:cartUpdated', { detail: { cart } }));
    return true;
  }

  function addToCart(product, qty) {
    qty = qty || 1;
    var cart = getCart();
    var idx = cart.findIndex(function (i) { return i.id === product.id; });
    if (idx > -1) {
      cart[idx].quantity += qty;
    } else {
      cart.push({
        id: product.id,
        name: product.name,
        subtitle: product.subtitle,
        price: product.price,
        priceNum: product.priceNum,
        // Firestore products expose images[]; older callers used image
        image: product.image || (Array.isArray(product.images) && product.images[0]) || '',
        quantity: qty
      });
    }
    saveCart(cart) && showToast('Added to cart — ' + product.name);
  }

  function removeFromCart(id) {
    var cart = getCart().filter(function (i) { return i.id !== id; });
    saveCart(cart);
  }

  function updateQty(id, qty) {
    var cart = getCart();
    var idx = cart.findIndex(function (i) { return i.id === id; });
    if (idx > -1) {
      if (qty < 1) { cart.splice(idx, 1); }
      else { cart[idx].quantity = qty; }
    }
    saveCart(cart);
  }

  function getCartTotal() {
    return getCart().reduce(function (sum, item) {
      return sum + (item.priceNum * item.quantity);
    }, 0);
  }

  function getCartCount() {
    return getCart().reduce(function (sum, item) { return sum + item.quantity; }, 0);
  }

  /* ─── Cart Icon Update ──────────────────────────────────────── */
  function updateAllCartIcons() {
    var count = getCartCount();
    var label = count > 0 ? 'Cart (' + count + ')' : 'Cart';

    // Text links like "Cart (0)"
    document.querySelectorAll('.cart-count-text').forEach(function (el) {
      el.textContent = label;
    });

    // Badge bubbles
    document.querySelectorAll('.cart-badge').forEach(function (el) {
      el.textContent = count;
      el.style.display = count > 0 ? 'flex' : 'none';
    });

    // Icon-only mobile cart link keeps its accessible name in sync with the badge
    document.querySelectorAll('.nav-cart-mobile').forEach(function (el) {
      el.setAttribute('aria-label', count > 0 ? 'Cart (' + count + ' items)' : 'Cart');
    });
  }

  /* ─── Toast Notification ────────────────────────────────────── */
  function showToast(message) {
    var container = document.getElementById('alfaaz-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'alfaaz-toast-container';
      container.style.cssText = [
        'position:fixed',
        'bottom:2rem',
        'left:50%',
        'transform:translateX(-50%)',
        'z-index:9999',
        'display:flex',
        'flex-direction:column',
        'align-items:center',
        'gap:0.5rem',
        'pointer-events:none'
      ].join(';');
      document.body.appendChild(container);
    }

    var toast = document.createElement('div');
    toast.style.cssText = [
      'background:#111111',
      'color:#ffffff',
      'font-family:\'Inter\',sans-serif',
      'font-size:0.78rem',
      'font-weight:500',
      'letter-spacing:0.04em',
      'padding:0.8rem 1.6rem',
      'border-radius:9999px',
      'box-shadow:0 8px 24px rgba(0,0,0,0.18)',
      'opacity:0',
      'transform:translateY(12px)',
      'transition:opacity 0.3s ease,transform 0.3s ease',
      'white-space:nowrap'
    ].join(';');
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(function () {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });

    setTimeout(function () {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(12px)';
      setTimeout(function () { toast.remove(); }, 350);
    }, 2800);
  }

  /* ─── Checkout (Demonstration Only) ─────────────────────────── */
  var checkoutState = { details: {} };

  function openCheckout() {
    var cart = getCart();
    if (cart.length === 0) { showToast('Your cart is empty'); return; }
    var modal = document.getElementById('alfaaz-checkout-modal');
    if (!modal) { buildCheckoutModal(); modal = document.getElementById('alfaaz-checkout-modal'); }
    modal.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    showCheckoutStep(1);
    renderCheckoutSummary(cart);
  }

  function closeCheckout() {
    var modal = document.getElementById('alfaaz-checkout-modal');
    if (modal) modal.classList.remove('is-open');
    document.body.style.overflow = '';
    checkoutState = { method: null, details: {} };
  }

  function showCheckoutStep(step) {
    [1, 2, 3].forEach(function (n) {
      var el = document.getElementById('checkout-step-' + n);
      if (el) el.style.display = n === step ? 'block' : 'none';
    });
  }

  function renderCheckoutSummary(cart) {
    var el = document.getElementById('checkout-order-summary');
    if (!el) return;
    var subtotal = getCartTotal();
    var shipping = calcDeliveryFee(subtotal);
    var html = cart.map(function (item) {
      return '<div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:0.6rem 0;border-bottom:1px solid rgba(0,0,0,0.07)">' +
        '<div style="display:flex;align-items:center;gap:0.75rem">' +
        '<img src="' + (item.image || 'logo.png') + '" alt="' + item.name + '" onerror="this.onerror=null;this.src=\'logo.png\'" style="width:48px;height:48px;object-fit:cover;border-radius:0.5rem;background:#f7f7f7">' +
        '<div><div style="font-size:0.78rem;font-weight:600;letter-spacing:0.04em;text-transform:uppercase">' + item.name + '</div>' +
        '<div style="font-size:0.72rem;color:#888;margin-top:2px">Qty: ' + item.quantity + '</div></div>' +
        '</div>' +
        '<div style="font-size:0.82rem;font-weight:500;white-space:nowrap">₹' + (item.priceNum * item.quantity).toLocaleString('en-IN') + '</div>' +
        '</div>';
    }).join('');
    html += '<div style="display:flex;justify-content:space-between;padding:0.6rem 0 0;font-size:0.8rem;color:#555"><span>Subtotal</span><span>₹' + subtotal.toLocaleString('en-IN') + '</span></div>' +
      '<div style="display:flex;justify-content:space-between;padding:0.35rem 0;font-size:0.8rem;color:#555"><span>Delivery</span><span>' + (shipping === 0 ? 'Free' : '₹' + shipping.toLocaleString('en-IN')) + '</span></div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:0.75rem 0 0;font-weight:600;font-size:0.9rem"><span>Total</span><span>₹' + (subtotal + shipping).toLocaleString('en-IN') + '</span></div>' +
      '<div style="font-size:0.66rem;color:#999;margin-top:0.6rem;letter-spacing:0.04em">Demonstration only — no payment will be collected.</div>';
    el.innerHTML = html;
  }

  function buildCheckoutModal() {
    var overlay = document.createElement('div');
    overlay.id = 'alfaaz-checkout-modal';
    overlay.innerHTML = [
      '<div class="checkout-modal__backdrop" id="checkout-backdrop"></div>',
      '<div class="checkout-modal__panel">',

        /* Header */
        '<div class="checkout-modal__header">',
          '<span class="checkout-modal__title">Checkout</span>',
          '<button class="checkout-modal__close" id="checkout-close-btn" aria-label="Close">',
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
          '</button>',
        '</div>',

        /* Order Summary */
        '<div class="checkout-modal__summary" id="checkout-order-summary"></div>',

        /* Step 1 — Demo notice + simulated methods */
        '<div id="checkout-step-1">',
          '<p class="checkout-modal__step-label">Demonstration Checkout</p>',
          '<div class="checkout-demo-notice">',
            '<span class="checkout-demo-notice__badge">Demo</span>',
            '<p class="checkout-demo-notice__text"><strong>This is a demonstration website.</strong> No real payments or financial transactions are processed. You will not be asked for card, UPI or bank details.</p>',
          '</div>',
          '<div class="checkout-modal__methods">',
            '<button class="checkout-method-btn" id="demo-method-online">',
              '<div class="checkout-method-btn__icon">',
                '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>',
              '</div>',
              '<div>',
                '<div class="checkout-method-btn__title">Online Payment (Demo)</div>',
                '<div class="checkout-method-btn__sub">Simulated — no payment will be taken</div>',
              '</div>',
            '</button>',
            '<button class="checkout-method-btn" id="demo-method-cod">',
              '<div class="checkout-method-btn__icon">',
                '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
              '</div>',
              '<div>',
                '<div class="checkout-method-btn__title">Cash on Delivery (Demo)</div>',
                '<div class="checkout-method-btn__sub">Simulated order — nothing is shipped</div>',
              '</div>',
            '</button>',
          '</div>',
        '</div>',

        /* Step 2 — Details Form */
        '<div id="checkout-step-2" style="display:none">',
          '<p class="checkout-modal__step-label">Shipping Details</p>',
          '<form id="checkout-details-form" class="checkout-form">',
            '<div class="checkout-form__group">',
              '<label class="checkout-form__label" for="cust-name">Full Name *</label>',
              '<input class="checkout-form__input" id="cust-name" type="text" required placeholder="Your full name" autocomplete="name">',
            '</div>',
            '<div class="checkout-form__group">',
              '<label class="checkout-form__label" for="cust-phone">Phone Number *</label>',
              '<input class="checkout-form__input" id="cust-phone" type="tel" required placeholder="+91 XXXXX XXXXX" autocomplete="tel">',
            '</div>',
            '<div class="checkout-form__group">',
              '<label class="checkout-form__label" for="cust-alt-phone">Alternate Phone (Optional)</label>',
              '<input class="checkout-form__input" id="cust-alt-phone" type="tel" placeholder="+91 XXXXX XXXXX">',
            '</div>',
            '<div class="checkout-form__group">',
              '<label class="checkout-form__label" for="cust-address">Full Delivery Address *</label>',
              '<textarea class="checkout-form__input checkout-form__textarea" id="cust-address" rows="3" required placeholder="House no., Street, City, State, PIN" autocomplete="street-address"></textarea>',
            '</div>',
            '<p style="font-size:0.7rem;color:#999;margin:0;">Details are used only to simulate an order in this demo. Nothing is sent to a server.</p>',
            '<div class="checkout-form__actions">',
              '<button type="button" class="checkout-form__back" id="checkout-back-btn">← Back</button>',
              '<button type="submit" class="checkout-form__submit" id="checkout-submit-btn">Place Demo Order</button>',
            '</div>',
          '</form>',
        '</div>',

        /* Step 3 — Simulated success */
        '<div id="checkout-step-3" style="display:none;text-align:center;padding:2rem 1.75rem">',
          '<div class="checkout-success__icon" id="checkout-success-icon">',
            '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
          '</div>',
          '<h3 class="checkout-success__title">Demo Order Placed</h3>',
          '<p class="checkout-success__subtitle" id="demo-success-text">This is a simulated confirmation — no payment was taken.</p>',
          '<p class="checkout-success__order-id">Demo Order ID: <strong id="success-order-id">—</strong></p>',
          '<p style="font-size:0.72rem;color:#999;margin:0 0 1.5rem">No card, UPI or bank details were collected.</p>',
          '<button class="checkout-success__continue" id="checkout-continue-btn">Continue Shopping</button>',
        '</div>',

      '</div>'
    ].join('');

    document.body.appendChild(overlay);

    /* Inject checkout modal CSS */
    if (!document.getElementById('alfaaz-checkout-css')) {
      var style = document.createElement('style');
      style.id = 'alfaaz-checkout-css';
      style.textContent = [
        '#alfaaz-checkout-modal{position:fixed;inset:0;z-index:9000;display:flex;align-items:flex-end;justify-content:center;opacity:0;pointer-events:none;transition:opacity 0.35s ease}',
        '#alfaaz-checkout-modal.is-open{opacity:1;pointer-events:auto}',
        '@media(min-width:600px){#alfaaz-checkout-modal{align-items:center}}',
        '.checkout-modal__backdrop{position:absolute;inset:0;background:rgba(0,0,0,0.55);backdrop-filter:blur(4px)}',
        '.checkout-modal__panel{position:relative;z-index:1;background:#fff;width:100%;max-width:520px;border-radius:1.25rem 1.25rem 0 0;padding:0;overflow:hidden;max-height:92svh;overflow-y:auto;transform:translateY(30px);transition:transform 0.35s cubic-bezier(0.4,0,0.2,1)}',
        '@media(min-width:600px){.checkout-modal__panel{border-radius:1.25rem;transform:scale(0.96)}}',
        '#alfaaz-checkout-modal.is-open .checkout-modal__panel{transform:translateY(0) scale(1)}',
        '.checkout-modal__header{display:flex;align-items:center;justify-content:space-between;padding:1.5rem 1.75rem 1rem;border-bottom:1px solid rgba(0,0,0,0.08);position:sticky;top:0;background:#fff;z-index:2}',
        '.checkout-modal__title{font-family:\'Cormorant Garamond\',Georgia,serif;font-size:1.4rem;font-weight:400;letter-spacing:0.02em;color:#111}',
        '.checkout-modal__close{background:none;border:none;cursor:pointer;color:#555;padding:4px;border-radius:50%;transition:background 0.2s ease;display:flex;align-items:center;justify-content:center}',
        '.checkout-modal__close:hover{background:rgba(0,0,0,0.06)}',
        '.checkout-modal__summary{padding:1.25rem 1.75rem;background:#f7f5f0;border-bottom:1px solid rgba(0,0,0,0.08)}',
        '.checkout-modal__step-label{font-size:0.7rem;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#888;padding:1.25rem 1.75rem 0.75rem;margin:0}',
        '.checkout-demo-notice{display:flex;gap:0.85rem;align-items:flex-start;margin:0 1.75rem 1.25rem;padding:1rem 1.1rem;background:#f7f5f0;border:1.5px solid rgba(0,0,0,0.1);border-radius:0.75rem}',
        '.checkout-demo-notice__badge{flex-shrink:0;background:#111;color:#fff;font-size:0.6rem;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;padding:0.3rem 0.6rem;border-radius:9999px;margin-top:2px}',
        '.checkout-demo-notice__text{font-size:0.78rem;line-height:1.5;color:#555;margin:0}',
        '.checkout-modal__methods{display:flex;flex-direction:column;gap:0.75rem;padding:0 1.75rem 1.5rem}',
        '.checkout-method-btn{display:flex;align-items:center;gap:1rem;padding:1.1rem 1.25rem;border:1.5px solid rgba(0,0,0,0.12);border-radius:0.75rem;background:#fff;cursor:pointer;text-align:left;transition:border-color 0.2s ease,background 0.2s ease;width:100%;font-family:\'Inter\',sans-serif}',
        '.checkout-method-btn:hover{border-color:#111;background:#f7f5f0}',
        '.checkout-method-btn__icon{width:40px;height:40px;border-radius:0.5rem;background:#f7f5f0;display:flex;align-items:center;justify-content:center;flex-shrink:0;color:#555}',
        '.checkout-method-btn__title{font-size:0.85rem;font-weight:600;color:#111;letter-spacing:0.02em}',
        '.checkout-method-btn__sub{font-size:0.75rem;color:#888;margin-top:2px}',
        '.checkout-form{padding:0 1.75rem 1.5rem;display:flex;flex-direction:column;gap:1rem}',
        '.checkout-form__group{display:flex;flex-direction:column;gap:0.4rem}',
        '.checkout-form__label{font-size:0.72rem;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#555}',
        '.checkout-form__input{width:100%;padding:0.75rem 1rem;border:1.5px solid rgba(0,0,0,0.12);border-radius:0.5rem;font-family:\'Inter\',sans-serif;font-size:0.88rem;color:#111;background:#fff;outline:none;transition:border-color 0.2s ease}',
        '.checkout-form__input:focus{border-color:#111}',
        '.checkout-form__textarea{resize:vertical;min-height:80px}',
        '.checkout-form__actions{display:flex;justify-content:space-between;align-items:center;margin-top:0.5rem}',
        '.checkout-form__back{background:none;border:none;font-family:\'Inter\',sans-serif;font-size:0.8rem;color:#888;cursor:pointer;text-decoration:underline;padding:0}',
        '.checkout-form__submit{background:#111;color:#fff;border:none;border-radius:9999px;padding:0.85rem 2.5rem;font-family:\'Inter\',sans-serif;font-size:0.78rem;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;cursor:pointer;transition:background 0.25s ease,transform 0.15s ease}',
        '.checkout-form__submit:hover{background:#333;transform:translateY(-1px)}',
        '.checkout-form__submit:disabled{opacity:0.6;cursor:not-allowed;transform:none}',
        '.checkout-success__icon{width:72px;height:72px;border-radius:50%;background:#f7f5f0;display:flex;align-items:center;justify-content:center;margin:0 auto 1.25rem;color:#111}',
        '.checkout-success__title{font-family:\'Cormorant Garamond\',Georgia,serif;font-size:1.6rem;font-weight:400;color:#111;margin:0 0 0.5rem}',
        '.checkout-success__subtitle{font-size:0.85rem;color:#888;margin:0 0 0.75rem}',
        '.checkout-success__order-id{font-size:0.8rem;color:#555;margin:0 0 1.5rem}',
        '.checkout-success__continue{display:block;width:100%;margin-top:0;padding:0.75rem;background:none;border:1.5px solid rgba(0,0,0,0.12);border-radius:9999px;font-family:\'Inter\',sans-serif;font-size:0.78rem;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#555;cursor:pointer;transition:border-color 0.2s ease,color 0.2s ease}',
        '.checkout-success__continue:hover{border-color:#111;color:#111}'
      ].join('\n');
      document.head.appendChild(style);
    }

    /* Events */
    document.getElementById('checkout-backdrop').addEventListener('click', closeCheckout);
    document.getElementById('checkout-close-btn').addEventListener('click', closeCheckout);
    document.getElementById('demo-method-online').addEventListener('click', function () {
      checkoutState.method = 'online';
      showCheckoutStep(2);
    });
    document.getElementById('demo-method-cod').addEventListener('click', function () {
      checkoutState.method = 'cod';
      showCheckoutStep(2);
    });
    document.getElementById('checkout-back-btn').addEventListener('click', function () {
      showCheckoutStep(1);
    });

    document.getElementById('checkout-details-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = document.getElementById('checkout-submit-btn');
      btn.textContent = 'Placing Demo Order…';
      btn.disabled = true;

      checkoutState.details = {
        name: document.getElementById('cust-name').value.trim(),
        phone: document.getElementById('cust-phone').value.trim(),
        altPhone: document.getElementById('cust-alt-phone').value.trim(),
        address: document.getElementById('cust-address').value.trim()
      };

      processDemoOrder(btn);
    });

    document.getElementById('checkout-continue-btn').addEventListener('click', function () {
      closeCheckout();
      window.location.href = 'shop.html';
    });
  }

  /* ─── Simulated Order Confirmation ──────────────────────────── */
  function processDemoOrder(btn) {
    var subtotal = getCartTotal();
    var shipping = calcDeliveryFee(subtotal);
    var orderId  = 'DEMO-' + Date.now().toString(36).toUpperCase();
    var order = {
      id: orderId,
      type: 'DEMO',
      method: checkoutState.method || 'online',
      items: getCart(),
      subtotal: subtotal,
      deliveryFee: shipping,
      total: subtotal + shipping,
      customer: checkoutState.details,
      date: new Date().toISOString(),
      status: 'Demo'
    };
    var orders = [];
    try { orders = JSON.parse(localStorage.getItem('alfaaz_orders') || '[]'); } catch (_) {}
    orders.push(order);
    try {
      localStorage.setItem('alfaaz_orders', JSON.stringify(orders));
    } catch (e) {
      showToast('Could not save the demo order — browser storage is unavailable.');
      if (btn) { btn.textContent = 'Place Demo Order'; btn.disabled = false; }
      return;
    }

    saveCart([]);
    showCheckoutStep(3);
    var oidEl = document.getElementById('success-order-id');
    if (oidEl) oidEl.textContent = orderId;
    var msgEl = document.getElementById('demo-success-text');
    if (msgEl) {
      msgEl.textContent = order.method === 'cod'
        ? 'Simulated Cash on Delivery order — nothing will be shipped and no payment was taken. No real order has been created.'
        : 'Simulated online payment — no payment was taken. No real order has been created.';
    }
    if (btn) { btn.textContent = 'Place Demo Order'; btn.disabled = false; }
  }

  /* ─── Expose Globals ─────────────────────────────────────── */
  window.AlfaazCart = {
    get: getCart,
    add: addToCart,
    remove: removeFromCart,
    updateQty: updateQty,
    getTotal: getCartTotal,
    getCount: getCartCount,
    openCheckout: openCheckout,
    showToast: showToast,
    // Delivery fee for an INR subtotal (free above the threshold)
    getDeliveryFee: calcDeliveryFee
  };

  /* ─── Init on DOM ready ──────────────────────────────────── */
  function init() {
    updateAllCartIcons();

    /* Wire up any "Add to Cart" buttons already in DOM */
    document.addEventListener('click', function (e) {
      var addBtn = e.target.closest('[data-add-to-cart]');
      if (addBtn) {
        e.preventDefault();
        var product = JSON.parse(addBtn.getAttribute('data-add-to-cart'));
        addToCart(product);
      }

      var buyBtn = e.target.closest('[data-buy-now]');
      if (buyBtn) {
        e.preventDefault();
        var p = JSON.parse(buyBtn.getAttribute('data-buy-now'));
        addToCart(p);
        openCheckout();
      }

      var checkoutBtn = e.target.closest('[data-open-checkout]');
      if (checkoutBtn) {
        e.preventDefault();
        openCheckout();
      }
    });

    /* Keep cart icon live across tab changes */
    window.addEventListener('alfaaz:cartUpdated', updateAllCartIcons);
    window.addEventListener('storage', function (e) {
      if (e.key === 'alfaaz_cart') updateAllCartIcons();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

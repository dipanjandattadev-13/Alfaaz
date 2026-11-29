# Aalfaz — Jewellery E-commerce Portfolio Project

A complete jewellery storefront and content-management demo built with plain HTML, CSS and JavaScript on Firebase Hosting, Cloud Firestore and Firebase Authentication. Product and editorial media are referenced by external URL, the storefront is India-only with INR pricing, and checkout runs in a clearly labelled demonstration mode.

Client work developed for Aalfaz, shared for portfolio purposes with the client's permission.

![Aalfaz home page](assets/screenshots/home-desktop.webp)

## Features

- Editorial homepage with a Ken Burns hero slideshow, featured product carousel, lookbook splits and a social video carousel
- Shop with category tabs, product counts, INR sorting and Firestore-backed catalogue loading with an offline demo fallback
- Product detail pages with image gallery, accordion details, related products, Add to Cart and Buy Now
- Cart with quantity controls, removal and live INR totals
- Demonstration checkout with simulated online and cash-on-delivery flows, order summarisation and confirmation — no payment information is collected or processed
- Product search across the catalogue (desktop overlay and mobile panel)
- Customer accounts with email/password and Google sign-in, stored in Firestore
- Admin CMS: in-place editing of page copy, images and social links; product create/edit/delete, featured toggle, stock and INR pricing
- Media managed entirely by external URLs (Cloudinary, Unsplash, etc.) with previews and URL validation in the admin panel
- Responsive layout from 320 px to desktop

| Shop | Product detail |
|---|---|
| ![Shop](assets/screenshots/shop-desktop.webp) | ![Product detail](assets/screenshots/product-details-desktop.webp) |

| Cart | Mobile |
|---|---|
| ![Cart](assets/screenshots/cart-desktop.webp) | ![Mobile home](assets/screenshots/home-mobile.webp) |

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, vanilla JavaScript (ES modules for Firebase-facing code) |
| Hosting | Firebase Hosting |
| Data | Cloud Firestore |
| Authentication | Firebase Authentication (email/password for the administrator, email/password and Google for customers) |
| Media | External image and video URLs stored in Firestore |
| Payments | None — demonstration checkout only |
| Build tooling | None; files are served statically |

Firebase SDK modules are loaded from the Firebase CDN (v10.12.2). No Firebase Storage, payment SDKs or serverless backend are used.

## Pages

| Page | Purpose |
|---|---|
| `index.html` | Home — hero, featured products, lookbook, social carousel |
| `shop.html` | Catalogue — category tabs, sorting, product grid |
| `product-details.html` | Product detail — gallery, price, cart actions, related products |
| `cart.html` | Cart — quantities, totals, delivery fee, checkout entry |
| `account.html` | Customer sign-in, registration and profile |
| `about.html`, `craftsmanship.html`, `care-guide.html` | Brand and product-care content |
| `shipping-returns.html`, `privacy-policy.html`, `terms.html` | Store policies |

## Admin panel

Administrator access uses Firebase Authentication email/password and a UID allowlist. The allowlist is configured in two places that must stay in sync:

- `js/firebase-config.js` → `ADMIN_UIDS`
- `firestore.rules` → `isAdmin()`

CMS capabilities:

- Open any page with `#admin` to enter editing mode (authorised accounts only)
- Edit page copy, images and social links in place; save writes to `siteContent/{page}` and `siteContent/main`
- Product management from the admin bar: create, edit, delete, toggle featured, set reviews, stock and INR price
- Multiple product image URLs with live previews and `http(s)` validation; invalid or unavailable media falls back gracefully
- Replace influencer image and video URLs with validation

There is no separate administration dashboard — all administration happens inside the live storefront. Admin mode is hidden for every other account. Firestore rules restrict writes to the allowlisted administrator; customer accounts may read and write only their own profile document.

## Firebase architecture

| Collection / document | Access |
|---|---|
| `products/{id}` | Public read; administrator write |
| `siteContent/{page}`, `siteContent/main` | Public read; administrator write |
| `users/{uid}` | Signed-in owner only |

Homepage content lives in `siteContent/home`; both `/` and `/index.html` resolve to it, so admin edits made from either URL update the same document.

Media is not hosted in Firebase Storage. Product images, influencer images and videos are stored as URLs inside Firestore documents and rendered directly by the storefront.

The administrator account is provisioned in the Firebase console; no credentials are stored in the repository.

## Pricing and checkout

- India is the only storefront region. All prices are displayed in INR with `₹` formatting.
- Product documents retain their `prices` map; the storefront and admin panel use the `IN` value.
- Delivery is free above ₹50,000; otherwise a flat ₹999 fee is added at checkout.
- Checkout is a demonstration: choose Online Payment (Demo) or Cash on Delivery (Demo), enter delivery details, and receive a simulated order confirmation. No card, UPI, bank details, payment gateway or financial transaction is involved. Simulated orders are kept in the browser's `localStorage` only.

## Folder structure

```
.
├── index.html · shop.html · product-details.html · cart.html · account.html
├── about.html · craftsmanship.html · care-guide.html
├── shipping-returns.html · privacy-policy.html · terms.html
├── css/
│   ├── styles.css               # Storefront styles
│   └── auth.css                 # Account page auth styles
├── js/
│   ├── firebase-config.js       # Firebase init + admin allowlist
│   ├── ecommerce.js             # Cart, delivery fees, demo checkout
│   ├── shop.js                  # Catalogue, tabs, sorting
│   ├── product-details.js       # Product page rendering
│   ├── demo-products.js         # Bundled fallback catalogue
│   ├── search.js                # Product search
│   ├── cms.js                   # In-place CMS and product management
│   ├── auth.js                  # Customer authentication
│   ├── navbar.js · mobile-menu.js · footer-parallax.js
│   ├── hero-slideshow.js · carousel.js · influencer-carousel.js
│   ├── shop-dropdown.js · split-parallax.js
├── assets/screenshots/          # README images
├── firebase.json · .firebaserc · firestore.rules · .gitignore
└── logo.png
```

## Local setup

The site is fully static. Serve the project root with any static server:

```bash
python -m http.server 8090
# or
npx serve .
```

Open `http://localhost:8090/`. No install or build step is required. Firestore-backed features require the Firebase project configuration described below.

## Firebase configuration

1. Create or open the Firebase project and add a Web App.
2. Copy the project's web config into `js/firebase-config.js`.
3. Enable Authentication providers: Email/Password and Google.
4. Add local and production domains under Authentication → Settings → Authorized domains.
5. Create a Cloud Firestore database and deploy `firestore.rules`.
6. Create the administrator account in Firebase Authentication and add its UID to `ADMIN_UIDS` and the rules allowlist.
7. Seed `products` and `siteContent` documents through the admin CMS or the Firebase console.

`.firebaserc` points at the portfolio project. `firebase.json` serves the repository root and excludes tooling and documentation.

## Deployment

```bash
firebase login
firebase deploy --only hosting,firestore:rules --project alfaaz-ca717
```

Deploy only after the Firebase project, Authentication providers, allowlist and domain settings are verified. The admin account password is managed exclusively in Firebase Authentication and never committed.

## Notes

- The shop falls back to bundled demonstration products if Firestore is unreachable.
- Customer accounts are optional for shopping; cart and demo checkout work without signing in.
- No payments are processed, no orders are fulfilled and no payment details are requested.
- No open-source licence is granted. Client work shared with permission for portfolio review.

## Connect

- You can connect with me at dipanjandatta.dev@gmail.com.

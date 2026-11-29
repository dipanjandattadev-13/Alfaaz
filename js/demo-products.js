/**
 * demo-products.js — bundled demonstration catalogue.
 * Used when Firestore has no products or cannot be reached, so the storefront
 * and product pages remain browsable. Admin-created Firestore products replace it.
 */
(function () {
  'use strict';

  var FEATURED = [
    { id:'ring-solitaire',  name:'SOLITAIRE RING',   category:'rings',     featured:true, subtitle:'Crafted in 18K gold',    badge:'new',            description:'A timeless solitaire ring crafted in 18K gold.',            images:['https://res.cloudinary.com/dwchxvpln/image/upload/q_auto/f_auto/v1778842384/file_00000000e4b4722f8e2c578c5734a676_jadeog.png','https://res.cloudinary.com/dwchxvpln/image/upload/q_auto/f_auto/v1778842386/file_0000000091d4722f99050295d4df3d55_rfvxmr.png'], prices:{IN:45000},  stock:{status:'in_stock',qty:50}, avgStars:5, reviewCount:41 },
    { id:'bangles-set',     name:'THE BANGLE SET',   category:'featured',  featured:true, subtitle:'Set of three',            badge:'new',            description:'Three hand-crafted bangles in 22K gold.',                   images:['https://res.cloudinary.com/dwchxvpln/image/upload/q_auto/f_auto/v1778842386/file_000000005dc8722f80fdcd06c66d08a0_qmpmmj.png','https://res.cloudinary.com/dwchxvpln/image/upload/q_auto/f_auto/v1778842389/file_00000000e0f8722f8134cab7a06e7b14_dokbto.png'], prices:{IN:125000}, stock:{status:'in_stock',qty:30}, avgStars:5, reviewCount:41 },
    { id:'pendant-pearl',   name:'PEARL PENDANT',    category:'pendants',  featured:true, subtitle:'Limited edition piece',   badge:'limited edition',description:'A rare freshwater pearl pendant on an 18K gold chain.',     images:['https://res.cloudinary.com/dwchxvpln/image/upload/q_auto/f_auto/v1778842383/file_000000008d20722f930db39bd306a08c_djuj0y.png','https://res.cloudinary.com/dwchxvpln/image/upload/q_auto/f_auto/v1778842383/file_000000001534722f8c47bcee05a10c49_qyvafp.png'], prices:{IN:32000},  stock:{status:'in_stock',qty:15}, avgStars:5, reviewCount:277 },
    { id:'chain-cuban',     name:'CUBAN CHAIN',      category:'featured',  featured:true, subtitle:'22K gold finish',         badge:'new',            description:'A bold Cuban link chain in 22K gold — a statement piece.',  images:['https://res.cloudinary.com/dwchxvpln/image/upload/q_auto/f_auto/v1778842387/file_00000000bf88722fab83a9a5152dbd3b_osqjva.png','https://res.cloudinary.com/dwchxvpln/image/upload/q_auto/f_auto/v1778842381/file_000000003d14722fabc2369201f40f39_pc4riq.png'], prices:{IN:58000},  stock:{status:'in_stock',qty:20}, avgStars:5, reviewCount:89 },
    { id:'earring-drop',    name:'DROP EARRINGS',    category:'earrings',  featured:true, subtitle:'Diamond studded',         badge:'new',            description:'Exquisite diamond-studded drop earrings in 18K gold.',      images:['https://images.unsplash.com/photo-1588444837495-c6cfeb53f32d?auto=format&fit=crop&w=800&q=80','https://images.unsplash.com/photo-1630019852942-f89202989a59?auto=format&fit=crop&w=800&q=80'], prices:{IN:28000}, stock:{status:'in_stock',qty:40}, avgStars:5, reviewCount:204 },
    { id:'bracelet-tennis', name:'TENNIS BRACELET',  category:'bracelets', featured:true, subtitle:'Lab-grown diamonds',      badge:'limited edition',description:'A tennis bracelet with lab-grown diamonds in 18K white gold.', images:['https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=800&q=80','https://images.unsplash.com/photo-1573408301185-9146fe634ad0?auto=format&fit=crop&w=800&q=80'], prices:{IN:75000}, stock:{status:'in_stock',qty:10}, avgStars:5, reviewCount:1042 }
  ];

  var CATALOGUE = {
    featured:    FEATURED,
    earrings: [
      { id:'earring-drop',  name:'DROP EARRINGS',  category:'earrings', subtitle:'Diamond studded', badge:'new', description:'Exquisite diamond-studded drop earrings in 18K gold.', images:['https://images.unsplash.com/photo-1588444837495-c6cfeb53f32d?auto=format&fit=crop&w=800&q=80','https://images.unsplash.com/photo-1630019852942-f89202989a59?auto=format&fit=crop&w=800&q=80'], prices:{IN:28000}, stock:{status:'in_stock',qty:40}, avgStars:5, reviewCount:204 },
      { id:'earring-hoop',  name:'HOOP EARRINGS',  category:'earrings', subtitle:'Gold plated',      badge:'new', description:'Everyday gold-plated hoops with a polished finish.', images:['https://images.unsplash.com/photo-1630019852942-f89202989a59?auto=format&fit=crop&w=800&q=80','https://images.unsplash.com/photo-1588444837495-c6cfeb53f32d?auto=format&fit=crop&w=800&q=80'], prices:{IN:18500}, stock:{status:'in_stock',qty:25}, avgStars:5, reviewCount:132 },
      { id:'earring-stud',  name:'STUD EARRINGS',  category:'earrings', subtitle:'Pearl accent',     badge:'',    description:'Classic pearl-accent studs for everyday wear.', images:['https://images.unsplash.com/photo-1617038260897-41a1f14a8ca0?auto=format&fit=crop&w=800&q=80','https://images.unsplash.com/photo-1611591437281-460bfbe1220a?auto=format&fit=crop&w=800&q=80'], prices:{IN:12000}, stock:{status:'in_stock',qty:35}, avgStars:5, reviewCount:87 }
    ],
    pendants: [
      { id:'pendant-pearl',   name:'PEARL PENDANT',   category:'pendants', subtitle:'Limited edition', badge:'limited edition', description:'A rare freshwater pearl pendant on an 18K gold chain.', images:['https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=800&q=80','https://images.unsplash.com/photo-1515562141589-67f0d999e5f6?auto=format&fit=crop&w=800&q=80'], prices:{IN:32000}, stock:{status:'in_stock',qty:15}, avgStars:5, reviewCount:277 },
      { id:'pendant-diamond', name:'DIAMOND PENDANT', category:'pendants', subtitle:'Solitaire cut',  badge:'new', description:'A solitaire-cut diamond pendant on a fine gold chain.', images:['https://images.unsplash.com/photo-1602751584552-8ba73aad10e1?auto=format&fit=crop&w=800&q=80','https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=800&q=80'], prices:{IN:68000}, stock:{status:'in_stock',qty:12}, avgStars:5, reviewCount:92 }
    ],
    rings:      [],
    bracelets:  [],
    anklets:    [],
    accessories:[]
  };

  var BY_ID = {};
  FEATURED.concat(CATALOGUE.earrings, CATALOGUE.pendants).forEach(function (p) {
    BY_ID[p.id] = p;
  });

  window.AlfaazDemo = {
    catalogue: CATALOGUE,
    byId: function (id) { return BY_ID[id] || null; }
  };
})();

import {
  FIREBASE_CONFIG, WHATSAPP_NUMBER, SITE_URL, ORDER_EMAIL_ENDPOINT
} from './firebase-config.js';

/* ---------- Constants ---------- */
const PAGE_SIZE = 12;
const CART_KEY = 'jsk-cart';
const CACHE_KEY = 'jsk-items-cache';
const WISH_KEY = 'jsk-wish';
const LOCAL_ORDERS_KEY = 'jsk-orders';
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const CLOUD_ON = FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.projectId !== 'YOUR_PROJECT_ID';
const EMAIL_ON = ORDER_EMAIL_ENDPOINT && !ORDER_EMAIL_ENDPOINT.startsWith('{');

const PACKS = {
  pc:  [{ label: '1 Pc', m: 1 }, { label: '3 Pc', m: 2.8 }, { label: '6 Pc', m: 5.3 }, { label: '12 Pc', m: 10 }],
  len: [{ label: '1 Meter', m: 1 }, { label: '5 Meter', m: 4.5 }, { label: '10 Meter', m: 8.5 }, { label: '25 Meter', m: 20 }]
};
const SIZES = [{ label: '4mm', m: 0.85 }, { label: '6mm', m: 1 }, { label: '8mm', m: 1.2 }, { label: '10mm', m: 1.45 }];
const KUNDAN_COLORS = [{ label: 'Gold', m: 1 }, { label: 'Rani Pink', m: 1.1 }, { label: 'Green', m: 1.1 }, { label: 'Multicolor', m: 1.2 }];
const METAL_COLORS = [{ label: 'Gold', m: 1 }, { label: 'Silver', m: 1 }];
const IVORY_COLORS = [{ label: 'Ivory', m: 1 }, { label: 'Cream', m: 1 }];

// Categories come only from the warehouse (settings/store). No sample categories are shown.
const DEFAULT_GROUPS = [];
// Live values from the warehouse (settings/store). Defaults apply until they arrive.
let GROUPS = DEFAULT_GROUPS;
let PREBOOK_ON = true;
const STORE_KEY = 'jsk-store';

/* ---------- Product helper (kept for the warehouse data shape) ---------- */
function P(id, name, group, sub, basePrice, o = {}, x = {}) {
  return {
    id, name, group, sub, basePrice,
    art: o.art || 'flat',
    colors: o.palette || ['#B8842E', '#E7C878'],
    unit: o.unit || null,            // 'pc' | 'len' | null
    sizes: !!o.sizes,
    colorOpts: o.colorOpts || null,
    tag: x.tag || '',
    preorder: !!x.preorder,
    stock: x.stock ?? 40,
    desc: x.desc || 'Hand-finished raw material for karigars and boutique makers. Price updates with the pack, size and colour you choose.'
  };
}
// Products come only from the warehouse. No sample products are shown.
const SAMPLE = [];

/* ---------- State ---------- */
let PRODUCTS = loadCache() || SAMPLE;
let db = null, fsLib = null;

/* ---------- Helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => 'Rs.' + Number(n).toFixed(2);
const byId = (id) => PRODUCTS.find(p => p.id === id);
const onShop = () => !!$('#shopGrid');
const hasVariants = (p) => !!((p.packOptions && p.packOptions.length) || (p.sizeOptions && p.sizeOptions.length) || (p.colorOptions && p.colorOptions.length));
const isFixed = (p) => !p.unit && !p.sizes && !p.colorOpts && !hasVariants(p);
const defaultSel = () => ({ pack: 0, size: 1, color: 0 });
const startSel = (p) => (hasVariants(p) ? { pack: 0, size: 0, color: 0 } : defaultSel());

function loadCache() {
  try { const c = JSON.parse(localStorage.getItem(CACHE_KEY)); return Array.isArray(c) && c.length ? c : null; } catch { return null; }
}

function options(p) {
  // Variant lists (from the warehouse) replace a kind; the other kinds keep the usual choices (e.g. Pack type)
  const vo = (list) => (list && list.length ? list.map(o => ({ label: o.label, price: Number(o.price) || 0, thumb: o.thumb || null, stock: o.stock ?? null, m: 1 })) : null);
  return {
    pack: vo(p.packOptions) || (p.unit ? PACKS[p.unit] : null),
    size: vo(p.sizeOptions) || (p.sizes ? SIZES : null),
    color: vo(p.colorOptions) || (p.colorOpts || null)
  };
}
// A sale takes a percentage off the price (set in the warehouse)
function saleAdj(p, n) { return round2(n * (1 - (Number(p.salePct) || 0) / 100)); }
function priceOf(p, sel) {
  const o = options(p);
  let m = 1;
  for (const kind of ['color', 'size', 'pack']) {
    const v = o[kind] && o[kind][sel[kind]];
    if (!v) continue;
    if (v.price > 0) return saleAdj(p, v.price);   // a variant with its own price
    m *= v.m || 1;                              // usual multiplier
  }
  return saleAdj(p, p.basePrice * m);
}
function labelOf(p, sel) {
  const o = options(p), parts = [];
  if (o.pack) parts.push(o.pack[sel.pack]?.label);
  if (o.size) parts.push(o.size[sel.size]?.label);
  if (o.color) parts.push(o.color[sel.color]?.label);
  return parts.join(' · ') || 'Standard';
}
function allSelections(p) {
  const o = options(p);
  const packs = o.pack ? o.pack.map((_, i) => i) : [0];
  const sizes = o.size ? o.size.map((_, i) => i) : [1];
  const colors = o.color ? o.color.map((_, i) => i) : [0];
  const out = [];
  packs.forEach(pack => sizes.forEach(size => colors.forEach(color => out.push({ pack, size, color }))));
  return out;
}
function priceRange(p) {
  const prices = allSelections(p).map(s => priceOf(p, s));
  return [Math.min(...prices), Math.max(...prices)];
}
function priceText(p) {
  const [lo, hi] = priceRange(p);
  return lo === hi ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`;
}

/* Placeholder picture (SVG data URI). Replace with real photos in the warehouse app. */
function artSVG(p) {
  const [c1, c2] = p.colors || ['#B8842E', '#E7C878'];
  let shapes = '';
  if (p.art === 'strand') {
    for (let i = 0; i < 9; i++) {
      const x = 20 + i * 22, y = 70 + Math.sin((i / 8) * Math.PI) * 60;
      shapes += `<circle cx="${x}" cy="${y}" r="9" fill="${c2}" stroke="${c1}" stroke-width="2"/>`;
    }
    shapes = `<path d="M20 70 Q100 190 180 70" fill="none" stroke="${c1}" stroke-width="2"/>` + shapes;
  } else if (p.art === 'cluster') {
    const pts = [[70, 80], [100, 70], [130, 82], [85, 110], [115, 112], [100, 140], [60, 120], [140, 118]];
    shapes = pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 2 ? 16 : 14}" fill="${i % 3 ? c2 : c1}"/>`).join('');
  } else {
    shapes = `<circle cx="100" cy="100" r="62" fill="${c1}"/><circle cx="100" cy="100" r="40" fill="${c2}"/><circle cx="100" cy="100" r="18" fill="#FFFDF8" opacity=".85"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#F1E6C9"/>${shapes}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/* Real product photo from the warehouse if there is one, otherwise the placeholder */
function imgFor(p, size = 'thumb') {
  return (size === 'photo' ? (p.photo || p.thumb) : (p.thumb || p.photo)) || artSVG(p);
}

/* Applies categories and the pre-booking switch from the warehouse */
function applyStore(data) {
  if (!data) return;
  if (Array.isArray(data.categories) && data.categories.length) {
    GROUPS = data.categories.map(c => {
      const name = typeof c === 'string' ? c : c.name;
      const known = DEFAULT_GROUPS.find(g => g.name === name);
      return { name, subs: (typeof c === 'object' && Array.isArray(c.subs) && c.subs) || known?.subs || [], photo: (typeof c === 'object' && c.photo) || null, feature: !!(typeof c === 'object' && c.feature) };
    });
  }
  if (typeof data.prebooking === 'boolean') PREBOOK_ON = data.prebooking;
  document.documentElement.classList.toggle('no-prebook', !PREBOOK_ON);
}

/* Category tiles on the homepage */
function renderCategoryGrid() {
  const el = $('#categoryGrid');
  if (!el) return;
  el.innerHTML = GROUPS.map(g => {
    const list = PRODUCTS.filter(p => p.group === g.name);
    const first = list[0];
    return `<a class="cat-tile" href="shop.html?cat=${encodeURIComponent(g.name)}">
      <div class="cat-thumb"><img src="${g.photo || (first ? imgFor(first) : artSVG({}))}" alt="" loading="lazy"></div>
      <div class="cat-body"><strong>${esc(g.name)}</strong></div>
    </a>`;
  }).join('');
}

function toast(msg, isErr = false) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

/* ---------- Cloud sync (cache first, then live) ---------- */
async function initCloud() {
  if (!CLOUD_ON) return;
  try {
    const appLib = await import(FB + 'firebase-app.js');
    const store = await import(FB + 'firebase-firestore.js');
    const app = appLib.initializeApp(FIREBASE_CONFIG);
    db = store.getFirestore(app);
    fsLib = store;
    store.onSnapshot(store.collection(db, 'items'), snap => {
      const items = snap.docs.filter(d => !d.data().hidden).map(d => ({ ...defaults(d.data()), id: d.id })).filter(p => p.name && p.basePrice > 0);
      if (items.length || !snap.metadata.fromCache) {
        PRODUCTS = items;
        try {
          let text = JSON.stringify(items.map(({ photo, ...rest }) => rest));
          if (text.length > 1500000) {   // too many photos to keep on a phone: keep the details only
            text = JSON.stringify(items.map(({ photo, thumb, colorOptions, ...rest }) => ({ ...rest, colorOptions: colorOptions && colorOptions.map(({ thumb: _, ...o }) => o) })));
          }
          localStorage.removeItem(CACHE_KEY);
          localStorage.setItem(CACHE_KEY, text);
        } catch { /* storage full: the page still works from the live feed */ }
        renderAll();
      }
    });
    store.onSnapshot(store.doc(db, 'settings', 'store'), snap => {
      if (!snap.exists()) return;
      applyStore(snap.data());
      try { localStorage.setItem(STORE_KEY, JSON.stringify(snap.data())); } catch { /* storage full */ }
      renderAll();
    });
  } catch (e) {
    console.warn('Cloud unavailable, using local data', e);
  }
}
function defaults(d) {
  return {
    name: d.name || '', group: d.group || 'Accessories', sub: d.sub || d.name || '',
    basePrice: Number(d.basePrice) || 0, art: d.art || 'flat', colors: d.colors || ['#B8842E', '#E7C878'],
    unit: d.unit || null, unitName: d.unitName || 'pc', sizes: !!d.sizes, colorOpts: d.colorOpts || null,
    packOptions: d.packOptions || null, sizeOptions: d.sizeOptions || null, colorOptions: d.colorOptions || null,
    tag: d.tag || '', preorder: !!d.preorder, stock: d.stock ?? 40, desc: d.desc || '',
    salePct: Number(d.salePct) || 0, featured: !!d.featured,
    photo: d.photo || null, thumb: d.thumb || null
  };
}

/* ---------- Cart ---------- */
// used only if the phone will not let us save (storage full or blocked)
let memoryCart = null;
function getCart() {
  if (memoryCart) return memoryCart.map(l => ({ ...l }));
  try { return JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch { return []; }
}
function setCart(c) {
  const text = JSON.stringify(c.map(({ thumb, ...line }) => line));   // no photos in the saved cart
  try {
    localStorage.setItem(CART_KEY, text);
    memoryCart = null;
  } catch {
    try {
      localStorage.removeItem(CACHE_KEY);   // the saved product photos make room for the cart
      localStorage.setItem(CART_KEY, text);
      memoryCart = null;
    } catch { memoryCart = c; }
  }
  renderCart();
}
// picture for a cart line, taken from the product list
function lineThumb(l) {
  const p = byId(l.productId);
  const colour = p && options(p).color?.find(o => o.label === l.colorPick);
  return colour?.thumb || p?.thumb || l.thumb || artSVG({ art: l.art, colors: l.colors });
}
// The chosen label for one kind (pack / size / colour), so the warehouse can take stock from that option
function pickLabel(p, kind, sel) {
  const list = options(p)[kind];
  return (list && sel && list[sel[kind]]?.label) || '';
}

/* ---------- Units (piece, pair, set...) ---------- */
// "1 pc", "22 pairs"
function units(p, n) {
  const u = p?.unitName || 'pc';
  return `${n} ${u}${n === 1 ? '' : u.endsWith('ch') ? 'es' : 's'}`;
}

/* ---------- Stock limits ---------- */
// how many pieces one "3 Pc" style pack takes
function piecesIn(packLabel) {
  const m = /^\s*(\d+)\s*(pc|pcs|piece|pieces)\b/i.exec(packLabel || '');
  return m ? Number(m[1]) : 1;
}
// how many more of this choice can be added, after what is already in the cart
function canAdd(p, sel, cart) {
  if (p.preorder && PREBOOK_ON) return Infinity;
  const mine = cart.filter(l => l.productId === p.id);
  const used = list => list.reduce((s, l) => s + l.qty * piecesIn(l.packPick), 0);
  let left = p.stock - used(mine);
  for (const [kind, field] of [['color', 'colorPick'], ['size', 'sizePick']]) {
    const o = options(p)[kind]?.[sel[kind]];
    if (o && o.stock != null) left = Math.min(left, o.stock - used(mine.filter(l => l[field] === o.label)));
  }
  return Math.max(0, Math.floor(left / piecesIn(pickLabel(p, 'pack', sel))));
}
// the same check for a line that is already in the cart
function roomFor(line, cart) {
  const p = byId(line.productId);
  if (!p) return Infinity;
  const o = options(p);
  const at = (list, label) => (list ? list.findIndex(x => x.label === label) : -1);
  return canAdd(p, { pack: at(o.pack, line.packPick), size: at(o.size, line.sizePick), color: at(o.color, line.colorPick) }, cart);
}

function addToCart(p, sel, qty = 1) {
  const label = labelOf(p, sel);
  const key = p.id + '::' + label;
  const cart = getCart();
  const line = cart.find(l => l.key === key);
  const room = canAdd(p, sel, cart);
  if (qty > room) { toast(room ? `Only ${room} more available` : 'No more pieces available', true); return; }
  const colourThumb = hasVariants(p) && options(p).color && options(p).color[sel.color] ? options(p).color[sel.color].thumb : null;
  if (line) line.qty += qty;
  else cart.push({ key, productId: p.id, name: p.name, variant: label, qty, price: priceOf(p, sel), preorder: p.preorder, unitName: p.unitName, art: p.art, colors: p.colors, thumb: colourThumb || p.thumb || null, packPick: pickLabel(p, 'pack', sel), sizePick: pickLabel(p, 'size', sel), colorPick: pickLabel(p, 'color', sel) });
  setCart(cart);
  toast(`Added "${p.name}" to cart`);
}
function cartTotal(cart) { return round2(cart.reduce((s, l) => s + l.price * l.qty, 0)); }

function renderCart() {
  const cart = getCart();
  const count = cart.reduce((s, l) => s + l.qty, 0);
  $('#cartCount').textContent = count;
  const body = $('#drawerBody');
  if (!body) return;
  if (!cart.length) {
    body.innerHTML = `<div class="empty-cart">Your cart is empty. Browse the collection and add your first pack.</div>`;
  } else {
    body.innerHTML = cart.map((l, i) => `
      <div class="line">
        <img src="${lineThumb(l)}" alt="">
        <div>
          <strong>${esc(l.name)}</strong>
          <small>${esc(l.variant)} · per ${esc(l.unitName || 'pc')}</small>
          <div class="line-actions">
            <button data-cq="-1" data-i="${i}" aria-label="Less">−</button>
            <span>${l.qty}</span>
            <button data-cq="1" data-i="${i}" aria-label="More">+</button>
            <button class="remove" data-rm="${i}">Remove</button>
          </div>
        </div>
        <div class="amt">${fmt(l.price * l.qty)}</div>
      </div>`).join('');
  }
  $('#subtotal').textContent = fmt(cartTotal(cart));
}

/* ---------- Product cards ---------- */
function cardHTML(p) {
  return `
    <article class="card" data-open="${esc(p.id)}" tabindex="0">
      <div class="thumb"><img src="${imgFor(p)}" width="200" height="200" loading="lazy" alt="${esc(p.name)}"></div>
      ${p.stock === 0 && !p.preorder ? '<span class="tag oos">Out of stock</span>' : (p.salePct > 0 ? '<span class="tag">Sale</span>' : (p.tag ? `<span class="tag">${esc(p.tag)}</span>` : ''))}
      <div class="body">
        <h3>${esc(p.name)}</h3>
        <span class="muted">${esc(p.group)}</span>
        <div class="foot">
          <span class="price">${priceText(p)} <small>/ ${esc(p.unitName || 'pc')}</small></span>
          <button class="btn btn-gold btn-sm" data-add="${esc(p.id)}">Add to Cart</button>
        </div>
      </div>
    </article>`;
}
function go(id) {
  if (onShop()) openDetail(id);
  else location.href = 'shop.html?product=' + encodeURIComponent(id);
}

/* ---------- Shared data helpers ---------- */
function sortList(list, mode) {
  const arr = [...list];
  const lo = p => priceRange(p)[0];
  const sorters = {
    'low': (a, b) => lo(a) - lo(b),
    'high': (a, b) => lo(b) - lo(a),
    'az': (a, b) => a.name.localeCompare(b.name),
    'za': (a, b) => b.name.localeCompare(a.name),
    'featured': (a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0)   // featured items first, the rest keep their order
  };
  return sorters[mode] ? arr.sort(sorters[mode]) : arr;
}

/* ---------- Mega panel (home and shop) ---------- */
function renderMega() {
  const panel = $('#megaPanel');
  if (!panel) return;
  panel.innerHTML = GROUPS.map(g => {
    const first = PRODUCTS.find(p => p.group === g.name);
    const src = g.photo || (first ? imgFor(first) : artSVG({}));
    const subs = (g.subs || []).map(n => `<a class="mega-sub" href="shop.html?cat=${encodeURIComponent(g.name)}&sub=${encodeURIComponent(n)}">${esc(n)}</a>`).join('');
    return `
    <div class="mega-col">
    <a class="mega-item" href="shop.html?cat=${encodeURIComponent(g.name)}">
      <span class="mega-thumb"><img src="${src}" alt="" loading="lazy"></span>
      <span class="mega-name">${esc(g.name)}</span>
    </a>
    ${subs ? `<button type="button" class="mega-toggle" aria-expanded="false" aria-label="Show ${esc(g.name)} types">+</button>` : ''}
    ${subs}
    </div>`;
  }).join('');
  $$('.mega-toggle', panel).forEach(b => b.addEventListener('click', () => {
    const open = b.parentElement.classList.toggle('open');
    b.setAttribute('aria-expanded', open);
    b.textContent = open ? '−' : '+';
  }));
  renderCatStrip();
}

/* Phone only: swipeable category buttons under the header */
function renderCatStrip() {
  const header = $('.site-header');
  if (!header) return;
  let strip = $('#catStrip');
  if (!strip) {
    strip = document.createElement('nav');
    strip.id = 'catStrip';
    strip.setAttribute('aria-label', 'Categories');
    header.after(strip);
  }
  const u = new URLSearchParams(location.search);
  const cat = u.get('cat') || '', sub = u.get('sub') || '';
  const chip = (label, href, on) => `<a class="${on ? 'on' : ''}" href="${href}">${esc(label)}</a>`;
  const link = g => 'shop.html?cat=' + encodeURIComponent(g);
  const subs = GROUPS.find(g => g.name === cat)?.subs || [];
  strip.hidden = u.has('product') || !GROUPS.length;
  strip.innerHTML = `<div>${chip('All', 'shop.html', onShop() && !cat)}${GROUPS.map(g => chip(g.name, link(g.name), g.name === cat)).join('')}</div>`
    + (subs.length ? `<div class="subs">${chip('All ' + cat, link(cat), !sub)}${subs.map(n => chip(n, link(cat) + '&sub=' + encodeURIComponent(n), n === sub)).join('')}</div>` : '');
}

/* ---------- Home page ---------- */
const home = { shown: PAGE_SIZE, sort: 'featured' };
/* Two banners built from the categories ticked "Banner" in the warehouse */
function renderBanners() {
  const el = $('#banners');
  if (!el) return;
  const featured = GROUPS.filter(g => g.feature).slice(0, 2);
  if (!featured.length) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = featured.map((g, i) => {
    const first = PRODUCTS.find(p => p.group === g.name);
    const src = g.photo || (first ? imgFor(first) : artSVG({}));
    return `
    <a class="banner banner-card" href="shop.html?cat=${encodeURIComponent(g.name)}">
      <div class="banner-text">
        <p class="eyebrow">Collection</p>
        <h2>${esc(g.name)}</h2>
        <span>Shop ${esc(g.name)}</span>
      </div>
      <div class="banner-media"><img src="${src}" alt="${esc(g.name)}" loading="lazy"></div>
    </a>`;
  }).join('');
}

function renderHome() {
  renderCategoryGrid();
  renderBanners();
  // Trending tiles: one per category group that has products
  const groupsWithItems = GROUPS.filter(g => PRODUCTS.some(p => p.group === g.name));
  const strip = $('#trendingStrip');
  if (strip) {
    strip.innerHTML = groupsWithItems.map(g => {
      const first = PRODUCTS.find(p => p.group === g.name);
      const [lo] = priceRange(first);
      return `<a class="tile" href="shop.html?cat=${encodeURIComponent(g.name)}">
        <img src="${imgFor(first)}" width="170" height="170" loading="lazy" alt="${esc(g.name)}">
        <div><strong>${esc(g.name)}</strong><span>from Rs. ${lo.toFixed(2)}</span></div></a>`;
    }).join('');
  }

  // Pre-booking grid
  const pre = $('#seasonalGrid');
  if (pre) {
    const items = PREBOOK_ON ? PRODUCTS.filter(p => p.preorder) : [];
    pre.innerHTML = items.map(cardHTML).join('') || '<p class="empty">No pre-booking items right now.</p>';
  }

  // All products grid
  const grid = $('#allGrid');
  if (grid) {
    const sorted = sortList(PRODUCTS, home.sort);
    grid.innerHTML = sorted.slice(0, home.shown).map(cardHTML).join('');
    $('#homeMore').hidden = home.shown >= sorted.length;
  }
}

/* ---------- Shop page ---------- */
const shop = { cat: '', sub: '', tag: '', q: '', sort: 'featured', shown: PAGE_SIZE, product: '' };

function readShopUrl() {
  const u = new URLSearchParams(location.search);
  shop.cat = u.get('cat') || '';
  shop.sub = u.get('sub') || '';
  shop.tag = u.get('tag') || '';
  shop.q = u.get('q') || '';
  shop.sort = u.get('sort') || 'featured';
  shop.product = u.get('product') || '';
}
function writeShopUrl() {
  const u = new URLSearchParams();
  if (shop.cat) u.set('cat', shop.cat);
  if (shop.sub) u.set('sub', shop.sub);
  if (shop.tag) u.set('tag', shop.tag);
  if (shop.q) u.set('q', shop.q);
  if (shop.sort !== 'featured') u.set('sort', shop.sort);
  history.replaceState(null, '', 'shop.html' + (u.toString() ? '?' + u : ''));
}

function filteredShop() {
  const q = shop.q.trim().toLowerCase();
  let list = PRODUCTS.filter(p => {
    if (shop.cat && p.group !== shop.cat) return false;
    if (shop.sub && p.sub !== shop.sub) return false;
    if (shop.tag === 'pre' && (!p.preorder || !PREBOOK_ON)) return false;
    if (shop.tag && shop.tag !== 'pre' && p.tag !== shop.tag) return false;
    if (q && !(p.name + ' ' + p.group + ' ' + p.sub).toLowerCase().includes(q)) return false;
    return true;
  });
  return sortList(list, shop.sort);
}

function renderShop() {
  // Group filter
  const gf = $('#groupFilter');
  const countFor = g => PRODUCTS.filter(p => p.group === g).length;
  gf.innerHTML = [`<button class="group-btn ${!shop.cat ? 'on' : ''}" data-group=""><span>All Products</span><span>${PRODUCTS.length}</span></button>`]
    .concat(GROUPS.map(g => `<button class="group-btn ${shop.cat === g.name ? 'on' : ''}" data-group="${esc(g.name)}"><span>${esc(g.name)}</span><span>${countFor(g.name)}</span></button>`))
    .join('');

  // Page title and controls
  $('#pageTitle').textContent = shop.sub || shop.cat || 'All Products';
  $('#sortSelect').value = shop.sort;
  $('#tagFilter').value = shop.tag;
  $('#shopSearch').value = shop.q;
  // Results
  const list = filteredShop();
  $('#resultCount').textContent = `${list.length} product${list.length === 1 ? '' : 's'}`;
  $('#shopGrid').innerHTML = list.slice(0, shop.shown).map(cardHTML).join('');
  $('#emptyState').hidden = list.length > 0;
  $('#loadMore').closest('.more-wrap').hidden = shop.shown >= list.length;
  writeShopUrl();
  renderCatStrip();
  window.initReveal && window.initReveal();
}

/* Product detail (shop page only) */
let detail = { id: '', sel: defaultSel(), qty: 1 };
function openDetail(id) {
  if ($('#catStrip')) $('#catStrip').hidden = true;
  const p = byId(id);
  if (!p) { toast('That product is not available right now.', true); return; }
  detail = { id, sel: startSel(p), qty: 1 };
  history.pushState(null, '', 'shop.html?product=' + encodeURIComponent(id));
  $('#listView').hidden = true;
  $('#detailView').hidden = false;
  renderDetail();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
// Any filter click leaves the product page and shows the list for that filter
function leaveDetail() {
  shop.product = '';
  closeDetail();
}
function closeDetail() {
  $('#listView').hidden = false;
  $('#detailView').hidden = true;
}
function renderDetail() {
  const p = byId(detail.id);
  if (!p) return;
  const o = options(p);
  const groups = [
    o.pack && { key: 'pack', title: p.unit === 'len' ? 'Length' : 'Pack', opts: o.pack },
    o.size && { key: 'size', title: 'Size', opts: o.size },
    o.color && { key: 'color', title: 'Colour', opts: o.color }
  ].filter(Boolean);
  const wish = (JSON.parse(localStorage.getItem(WISH_KEY) || '[]')).includes(p.id);
  const fixed = isFixed(p);
  const price = fixed ? fmt(p.basePrice) : fmt(priceOf(p, detail.sel));
  const preNow = p.preorder && PREBOOK_ON;
  const status = preNow ? 'Pre-booking: dispatch in 2 to 4 weeks'
    : p.stock > 0 ? (p.stock < 10 ? 'Limited stock' : 'In stock') : 'Out of stock';
  const colourPic = hasVariants(p) && o.color && o.color[detail.sel.color] ? o.color[detail.sel.color].thumb : null;
  const warn = preNow || p.stock < 10;
  const room = canAdd(p, detail.sel, getCart());
  detail.qty = Math.max(1, Math.min(detail.qty, room));
  const picked = o.color?.[detail.sel.color];
  const pickedSize = o.size?.[detail.sel.size];
  const stocks = [picked?.stock, pickedSize?.stock].filter(n => n != null);
  const pieces = Math.min(p.stock, ...stocks);
  const related = PRODUCTS.filter(x => x.group === p.group && x.id !== p.id).slice(0, 4);
  $('#detailBody').innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb">
      <a href="index.html">Home</a><span>/</span>
      <a href="shop.html?cat=${encodeURIComponent(p.group)}">${esc(p.group)}</a><span>/</span>
      <span>${esc(p.name)}</span>
    </nav>
    <div class="pdp">
      <div class="pdp-img"><img src="${colourPic || imgFor(p, 'photo')}" alt="${esc(p.name)}"></div>
      <div class="pdp-info">
        <p class="eyebrow">${esc(p.group)}</p>
        <h1 class="pdp-title">${esc(p.name)}</h1>
        ${p.sub && p.sub !== p.name ? `<p class="muted pdp-sub">${esc(p.sub)}</p>` : ''}
        <div class="pdp-price-row">
          <span class="detail-price" id="dPrice">${price} <small style="font-size:.5em">per ${esc(p.unitName || 'pc')}</small></span>
          <span class="stock-note ${warn ? 'warn' : ''}">${preNow ? status : pieces > 0 ? `${units(p, pieces)} available` : 'Out of stock'}</span>
        </div>
        <p class="pdp-note muted">${fixed ? 'Fixed price per pack.' : 'The price updates with the pack, size and colour you choose.'}</p>
        ${groups.map(g => `
          <div class="opt"><span class="opt-title">${g.title}</span>
            <div class="opt-row">${g.opts.map((x, i) => `<button class="chip ${detail.sel[g.key] === i ? 'on' : ''}" data-opt="${g.key}" data-idx="${i}">${x.label}${hasVariants(p) && x.price > 0 ? ` · ${fmt(x.price)}` : ''}${!preNow && x.stock != null ? (x.stock > 0 ? ` (${units(p, x.stock)})` : ' (sold out)') : ''}</button>`).join('')}</div>
          </div>`).join('')}
        <div class="pdp-buy">
          <div class="qty"><button data-dq="-1" aria-label="Less">−</button><span>${detail.qty}</span><button data-dq="1" aria-label="More">+</button></div>
          <button class="btn btn-primary" id="dAdd" ${room ? '' : 'disabled'}>${room ? 'Add to Cart' : 'No more available'}</button>
          <button class="btn btn-outline" id="dWish" aria-pressed="${wish}">${wish ? 'Saved to wishlist' : 'Save to wishlist'}</button>
        </div>
        <ul class="pdp-points">
          <li>Dispatched the next business day after payment is confirmed.</li>
          <li>Delivered across Pakistan.</li>
          <li>Packed to prevent stones and strands from being damaged in transit.</li>
        </ul>
      </div>
    </div>
    <section class="pdp-details">
      <div>
        <h2>About this item</h2>
        <p>${esc(p.desc || 'For full specifications or bulk pricing, message us on WhatsApp.')}</p>
      </div>
      <table class="spec-table"><tbody>
        <tr><th>Category</th><td>${esc(p.group)}</td></tr>
        <tr><th>Type</th><td>${esc(p.sub || p.name)}</td></tr>
        ${groups.map(g => `<tr><th>${g.title}</th><td>${g.opts.map(x => esc(x.label)).join(', ')}</td></tr>`).join('')}
        <tr><th>Availability</th><td>${status}</td></tr>
      </tbody></table>
    </section>
    ${related.length ? `<section class="pdp-related"><h2>More in ${esc(p.group)}</h2><div class="grid">${related.map(cardHTML).join('')}</div></section>` : ''}`;
}

/* ---------- Checkout ---------- */
const deliveryFor = province => (!province ? 0 : province === 'Sindh' ? 200 : 250);
function updateTotals() {
  const items = cartTotal(getCart());
  const dc = deliveryFor($('#checkoutForm').province.value);
  $('#sumItems').textContent = fmt(items);
  $('#sumDelivery').textContent = dc ? fmt(dc) : 'Select province';
  $('#sumTotal').textContent = fmt(items + dc);
}

function openCheckout() {
  const cart = getCart();
  if (!cart.length) { toast('Your cart is empty.', true); return; }
  closeDrawer();
  $('#checkout').classList.add('open');
  $('#sumLines').innerHTML = cart.map(l => `<div class="summary-line"><span>${esc(l.name)} <span class="muted">× ${units(l, l.qty)}</span></span><span>${fmt(l.price * l.qty)}</span></div>`).join('');
  updateTotals();
  $('#formError').textContent = '';
}
function closeCheckout() { $('#checkout').classList.remove('open'); }
function openDrawer() { $('#drawer').classList.add('open'); $('#scrim').classList.add('open'); renderCart(); }
function closeDrawer() { $('#drawer').classList.remove('open'); if (!$('#checkout').classList.contains('open')) $('#scrim').classList.remove('open'); }

async function placeOrder(e) {
  e.preventDefault();
  const f = e.target;
  const name = f.name.value.trim();
  const phone = f.phone.value.trim();
  const address = f.address.value.trim();
  const city = f.city.value.trim();
  const notes = f.notes.value.trim();
  const province = f.province.value;
  const err = $('#formError');
  if (!name || !phone || !address || !city || !province) { err.textContent = 'Please fill in all required fields.'; return; }
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) { err.textContent = 'Please enter a valid phone number, for example 03XX-XXXXXXX.'; return; }
  // stock may have changed since the item was added
  const inCart = getCart();
  const short = inCart.find((l, i) => {
    const rest = inCart.filter((_, j) => j !== i);
    return l.qty > roomFor(l, rest);
  });
  if (short) { err.textContent = `Not enough stock for ${short.name} (${short.variant}). Please reduce it in your cart.`; return; }
  err.textContent = '';

  const cart = getCart();
  const btn = $('#placeBtn');
  btn.disabled = true; btn.textContent = 'Placing order…';

  const order = {
    status: 'pending',
    createdAt: new Date().toISOString(),
    customer: { name, phone, address, city: `${city}, ${province}`, province, notes },
    deliveryCharges: deliveryFor(province),
    lines: cart.map(l => ({ itemId: l.productId, name: l.name, qty: l.qty, price: l.price, variant: l.variant, preorder: l.preorder, packPick: l.packPick || '', sizePick: l.sizePick || '', colorPick: l.colorPick || '' })),
    total: cartTotal(cart) + deliveryFor(province),
    hasPreorder: cart.some(l => l.preorder)
  };

  let id;
  try {
    if (db && fsLib) {
      const ref = await fsLib.addDoc(fsLib.collection(db, 'orders'), order);
      id = ref.id;
    } else {
      id = 'local' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const saved = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '[]');
      saved.push({ id, ...order });
      localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(saved));
    }
  } catch (ex) {
    console.error(ex);
    btn.disabled = false; btn.textContent = 'Place Order';
    err.textContent = 'Could not place the order. Please try again or WhatsApp us.';
    return;
  }

  // Notification email: fire and forget, never blocks the customer
  if (EMAIL_ON) {
    fetch(ORDER_EMAIL_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...order }) }).catch(() => {});
  }

  setCart([]);
  f.reset();
  btn.disabled = false; btn.textContent = 'Place Order';
  closeCheckout();
  showOrderDialog(id, order);
}

function showOrderDialog(id, order) {
  const ref = id.slice(-8).toUpperCase();
  $('#orderRef').textContent = ref;
  $('#waOrder').href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent([
    'Assalam o Alaikum, I placed an order. Reference: ' + ref,
    ...(order ? order.lines.map(l => `${l.name} (${l.variant}) x ${l.qty}`) : []),
    ...(order ? [`Delivery: ${fmt(order.deliveryCharges)}`, `Total: ${fmt(order.total)}`, `Name: ${order.customer.name}`, `City: ${order.customer.city}`] : [])
  ].join('\n'))}`;
  $('#orderDialog').classList.add('open');
}

/* ---------- Overlays injected once ---------- */
function injectOverlays() {
  document.body.insertAdjacentHTML('beforeend', `
    <div class="scrim" id="scrim"></div>
    <aside class="drawer" id="drawer" aria-label="Cart">
      <div class="drawer-head"><h3>Your Cart</h3><button id="drawerClose" aria-label="Close">×</button></div>
      <div class="drawer-body" id="drawerBody"></div>
      <div class="drawer-foot">
        <div class="row"><span>Subtotal</span><b id="subtotal">Rs.0.00</b></div>
        <button class="btn btn-primary" id="checkoutBtn">Checkout</button>
      </div>
    </aside>
    <section class="checkout" id="checkout" aria-label="Checkout">
      <div class="checkout-inner">
        <button class="back-cart" id="backToCart">← Back to Cart</button>
        <h1>Checkout</h1>
        <div class="checkout-grid">
          <div class="card-panel">
            <h3>Order Summary</h3>
            <div id="sumLines"></div>
            <div class="summary-line"><span>Items</span><span id="sumItems">Rs.0.00</span></div>
            <div class="summary-line"><span>Delivery charges</span><span id="sumDelivery">Select province</span></div>
            <p class="dc-note">Sindh: Rs.200 · Other provinces: Rs.250</p>
            <div class="summary-total"><span>Total</span><span id="sumTotal">Rs.0.00</span></div>
          </div>
          <div class="card-panel">
            <form id="checkoutForm" novalidate>
              <h3>Delivery details</h3>
              <label>Full name *<input name="name" autocomplete="name" required></label>
              <label>Phone *<input name="phone" inputmode="tel" autocomplete="tel" placeholder="03XX-XXXXXXX" required><span class="hint">for example 03XX-XXXXXXX</span></label>
              <label>Delivery address *<textarea name="address" required></textarea></label>
              <label>Province *<select name="province" required>
                <option value="">Select your province</option>
                <option>Sindh</option><option>Punjab</option><option>Khyber Pakhtunkhwa</option><option>Balochistan</option>
                <option>Islamabad</option><option>Gilgit-Baltistan</option><option>Azad Kashmir</option>
              </select></label>
              <label>City *<input name="city" autocomplete="address-level2" required></label>
              <label>Notes (optional)<textarea name="notes"></textarea></label>
              <div class="wa-note"><strong>Next steps are on WhatsApp</strong>After you place the order, we will confirm it with you on WhatsApp. Payment and all other steps are done there. No payment is taken on this website.</div>
              <div class="form-error" id="formError" role="alert"></div>
              <button class="btn btn-primary" id="placeBtn" type="submit">Place Order</button>
            </form>
          </div>
        </div>
      </div>
    </section>
    <div class="dialog" id="orderDialog" role="dialog" aria-modal="true">
      <div class="dialog-card">
        <p class="eyebrow">Thank you</p>
        <h2>Order placed</h2>
        <p>Payment and the next steps are on WhatsApp. Press the button below to send us your order.</p>
        <p>Your reference:</p>
        <div class="ref" id="orderRef"></div>
        <a class="btn btn-gold" id="waOrder" target="_blank" rel="noopener">Send on WhatsApp</a>
        <button class="btn btn-outline" id="closeDialog">Close</button>
      </div>
    </div>
    <div class="toasts" id="toasts" aria-live="polite"></div>`);
}

/* ---------- Wiring ---------- */
function wireGlobal() {
  // Header
  $('#cartBtn').addEventListener('click', openDrawer);
  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#scrim').addEventListener('click', () => { closeDrawer(); closeNav(); closeFilters(); });
  $('#checkoutBtn').addEventListener('click', openCheckout);
  $('#backToCart').addEventListener('click', () => { closeCheckout(); openDrawer(); });
  $('#checkoutForm').addEventListener('submit', placeOrder);
  $('#checkoutForm').province.addEventListener('change', updateTotals);
  $('#closeDialog').addEventListener('click', () => $('#orderDialog').classList.remove('open'));

  // Cart drawer actions
  $('#drawerBody').addEventListener('click', e => {
    const cart = getCart();
    const cq = e.target.closest('[data-cq]');
    const rm = e.target.closest('[data-rm]');
    if (cq) {
      const i = Number(cq.dataset.i);
      if (Number(cq.dataset.cq) > 0 && roomFor(cart[i], cart) < 1) { toast('No more pieces available', true); return; }
      cart[i].qty += Number(cq.dataset.cq);
      if (cart[i].qty < 1) cart.splice(i, 1);
      setCart(cart);
    } else if (rm) {
      cart.splice(Number(rm.dataset.rm), 1);
      setCart(cart);
      toast('Item removed from cart');
    }
  });

  // Mobile nav
  $('#menuBtn').addEventListener('click', () => { $('#mainNav').classList.toggle('open'); $('#scrim').classList.toggle('open'); });
  $('#megaBtn')?.addEventListener('click', () => { if (window.matchMedia('(max-width: 900px)').matches) $('#megaPanel').classList.toggle('open'); });

  // Escape closes overlays
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if ($('#orderDialog').classList.contains('open')) $('#orderDialog').classList.remove('open');
    else if ($('#checkout').classList.contains('open')) closeCheckout();
    else if ($('#drawer').classList.contains('open')) closeDrawer();
    closeNav(); closeFilters();
  });

  // Product card and add buttons (delegated)
  document.addEventListener('click', e => {
    const add = e.target.closest('[data-add]');
    if (add) {
      e.stopPropagation();
      const p = byId(add.dataset.add);
      if (!p) return;
      if (isFixed(p)) addToCart(p, defaultSel());
      else go(p.id);
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) go(open.dataset.open);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('[data-open]')) go(e.target.dataset.open);
  });

  // Hero, home
  wireHero();
  $('#homeSort')?.addEventListener('change', e => { home.sort = e.target.value; home.shown = PAGE_SIZE; renderHome(); });
  $('#homeMore')?.addEventListener('click', () => { location.href = 'shop.html'; });
  $('#newsletterForm')?.addEventListener('submit', e => { e.preventDefault(); toast('Thank you. You are on the restock list.'); e.target.reset(); });
}

function wireHero() {
  const slides = $$('.slide');
  if (!slides.length) return;
  const dots = $('#dots');
  dots.innerHTML = slides.map((_, i) => `<button data-dot="${i}" aria-label="Slide ${i + 1}"></button>`).join('');
  let idx = 0;
  const show = n => {
    idx = (n + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('on', i === idx));
    $$('button', dots).forEach((b, i) => b.classList.toggle('on', i === idx));
  };
  $('#prevSlide').addEventListener('click', () => show(idx - 1));
  $('#nextSlide').addEventListener('click', () => show(idx + 1));
  dots.addEventListener('click', e => { const b = e.target.closest('[data-dot]'); if (b) show(Number(b.dataset.dot)); });
  show(0);
  // change slide every 3 seconds; any tap, swipe or arrow starts the 3 seconds again
  let timer;
  const restart = () => {
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) show(idx + 1); }, 3000);
  };
  const hero = $('.hero');
  let startX = null;
  hero.addEventListener('touchstart', e => { startX = e.touches[0].clientX; clearInterval(timer); }, { passive: true });
  hero.addEventListener('touchend', e => {
    const moved = startX === null ? 0 : e.changedTouches[0].clientX - startX;
    if (Math.abs(moved) > 40) show(idx + (moved < 0 ? 1 : -1));
    restart();
  });
  hero.addEventListener('touchcancel', restart);
  hero.addEventListener('click', restart);
  restart();
}

function closeNav() { $('#mainNav')?.classList.remove('open'); }
function closeFilters() { $('#filters')?.classList.remove('open'); }

function wireShop() {
  $('#groupFilter').addEventListener('click', e => {
    const b = e.target.closest('[data-group]');
    if (!b) return;
    leaveDetail(); shop.cat = b.dataset.group; shop.sub = ''; shop.shown = PAGE_SIZE; closeFilters(); renderShop();
  });
  $('#tagFilter').addEventListener('change', e => { leaveDetail(); shop.tag = e.target.value; shop.shown = PAGE_SIZE; renderShop(); });
  $('#sortSelect').addEventListener('change', e => { leaveDetail(); shop.sort = e.target.value; shop.shown = PAGE_SIZE; renderShop(); });
  $('#shopSearch').addEventListener('input', e => { leaveDetail(); shop.q = e.target.value; shop.shown = PAGE_SIZE; renderShop(); });
  $('#loadMore').addEventListener('click', () => { shop.shown += PAGE_SIZE; renderShop(); });
  $('#filterBtn').addEventListener('click', () => { $('#filters').classList.add('open'); $('#scrim').classList.add('open'); });
  $('#filterClose').addEventListener('click', () => { closeFilters(); $('#scrim').classList.remove('open'); });
  $('#backToShop').addEventListener('click', e => { e.preventDefault(); history.pushState(null, '', 'shop.html' + (location.search.includes('cat') ? '' : '')); applyShopRoute(); });

  // Detail controls
  $('#detailBody').addEventListener('click', e => {
    const opt = e.target.closest('[data-opt]');
    const dq = e.target.closest('[data-dq]');
    if (opt) { detail.sel[opt.dataset.opt] = Number(opt.dataset.idx); renderDetail(); return; }
    if (dq) { detail.qty = Math.max(1, detail.qty + Number(dq.dataset.dq)); renderDetail(); return; }
    if (e.target.closest('#dAdd')) {
      const p = byId(detail.id);
      if (p) { addToCart(p, detail.sel, detail.qty); renderDetail(); }
      return;
    }
    if (e.target.closest('#dWish')) {
      const list = JSON.parse(localStorage.getItem(WISH_KEY) || '[]');
      const i = list.indexOf(detail.id);
      if (i >= 0) list.splice(i, 1); else list.push(detail.id);
      localStorage.setItem(WISH_KEY, JSON.stringify(list));
      renderDetail();
    }
  });
}

function applyShopRoute() {
  readShopUrl();
  if (shop.product) {
    const pr = byId(shop.product);
    detail = { id: shop.product, sel: pr ? startSel(pr) : defaultSel(), qty: 1 };
    $('#listView').hidden = true;
    $('#detailView').hidden = false;
    renderDetail();
  } else {
    closeDetail();
    renderShop();
  }
}

/* ---------- Render everything ---------- */
function renderAll() {
  renderMega();
  renderCart();
  // an open product page must show the new data too (and keep its own link)
  if (onShop()) {
    if ($('#detailView').hidden) renderShop();
    else renderDetail();
  }
  else renderHome();
  window.initReveal && window.initReveal();
}

/* ---------- Boot ---------- */
try { applyStore(JSON.parse(localStorage.getItem(STORE_KEY) || 'null')); } catch { /* ignore bad cache */ }
injectOverlays();
wireGlobal();
if (onShop()) {
  wireShop();
  applyShopRoute();
  window.addEventListener('popstate', applyShopRoute);
} else {
  renderHome();
}
renderAll();
initCloud();

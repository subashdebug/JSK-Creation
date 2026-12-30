import { FIREBASE_CONFIG, SITE_URL } from './firebase-config.js';

/* ---------- Config ---------- */
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const CLOUD_ON = FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.projectId !== 'YOUR_PROJECT_ID';
const KEY = {
  items: 'jsk-items-cache',          // same key the storefront reads
  orders: 'jsk-orders',              // same key the storefront writes in local mode
  invoices: 'jsk-wh-invoices',
  bank: 'jsk-wh-bank',
  pass: 'jsk-wh-pass',
  auth: 'jsk-wh-auth',
  store: 'jsk-store'               // categories + pre-booking switch, read by the storefront too
};
const DEFAULT_CATS = ['Traditional / Regional', 'Crystal & Beads', 'Kundan', 'AD Kundan', 'Fancy Kundan', 'Pendant', 'Chains & Dori', 'Wire & Tar', 'Jewellery Findings', 'Accessories'];
const COLOR_SETS = {
  none: null,
  kundan: [{ label: 'Gold', m: 1 }, { label: 'Rani Pink', m: 1.1 }, { label: 'Green', m: 1.1 }, { label: 'Multicolor', m: 1.2 }],
  metal: [{ label: 'Gold', m: 1 }, { label: 'Silver', m: 1 }],
  ivory: [{ label: 'Ivory', m: 1 }, { label: 'Cream', m: 1 }]
};
const PH = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><rect width="60" height="60" fill="#F1E6C9"/><circle cx="30" cy="30" r="16" fill="#B8842E"/></svg>');
const TITLES = { dashboard: 'Dashboard', orders: 'Naya Order', inventory: 'Inventory', categories: 'Categories', 'invoice-new': 'New Invoice', invoices: 'Invoice History', 'invoice-view': 'Bill', earnings: 'Monthly Earnings', 'bulk-orders': 'Multi-Client Orders', 'bulk-invoice': 'New Multi-Client Order', 'bulk-view': 'Multi-Client Order', clients: 'Clients', bank: 'Bank Details', data: 'Data Cleanup', 'item-new': 'Add Item' };

/* ---------- State ---------- */
const S = { items: [], orders: [], invoices: [], bank: { accounts: [], defaultId: '' }, store: { categories: [], prebooking: true } };
let db = null, fsLib = null, booted = false;
let auth = null, authLib = null;
let draft = freshDraft();
let editBankId = '';
let jsPdfPromise = null;

/* ---------- Helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => 'Rs.' + Number(n || 0).toFixed(2);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const refOf = (id) => String(id).slice(-8).toUpperCase();
const karachiDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
const karachiDateTime = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Karachi' });
const byNewest = (a, b) => String(b.createdAt).localeCompare(String(a.createdAt));
const readLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const clean = (o) => JSON.parse(JSON.stringify(o));
const currentPage = () => { const p = (location.hash || '#dashboard').slice(1); return TITLES[p] ? p : 'dashboard'; };
function freshDraft() { return { client: { name: '', phone: '', address: '', date: '' }, lines: [], delivery: 0, discount: 0, editId: null, activeLine: null }; }

function toast(msg, err = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

function openModal(html) {
  const m = $('#modal');
  $('#modalBody').innerHTML = html;
  m.hidden = false;
  $$('[data-close]', m).forEach(b => b.addEventListener('click', closeModal));
  return $('#modalBody');
}
function closeModal() { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; }

/* ---------- Auth (SHA-256 password, convenience gate) ---------- */
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function isAuthed() { return !!(sessionStorage.getItem(KEY.auth) || localStorage.getItem(KEY.auth)); }
function setupLockForm() {
  if (CLOUD_ON) {
    // Firebase sign-in: staff email and password from Firebase Authentication
    $('#emailWrap').hidden = false;
    $('#email').required = true;
    $('#pw2Wrap').hidden = true;
    $('#pw2').required = false;
    $('#lockTitle').textContent = 'Staff sign in';
    $('#lockSub').textContent = 'Use the email and password your manager gave you.';
    $('#authBtn').textContent = 'Sign in';
    return;
  }
  $('#emailWrap').hidden = true;
  $('#email').required = false;
  const isSetup = !localStorage.getItem(KEY.pass);
  $('#lockTitle').textContent = isSetup ? 'Set a staff password' : 'Sign in';
  $('#lockSub').textContent = isSetup ? 'First run. Choose a password for this ledger (at least 6 characters).' : 'Enter the staff password.';
  $('#pw2Wrap').hidden = !isSetup;
  $('#pw2').required = isSetup;
  $('#authBtn').textContent = isSetup ? 'Save password' : 'Sign in';
}
$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#authError');
  err.textContent = '';
  if (!crypto?.subtle) { err.textContent = 'Open this page through https or a local server (localhost).'; return; }
  const pw = $('#pw').value;
  const remember = $('#remember').checked;
  if (CLOUD_ON) {
    const btn = $('#authBtn');
    btn.disabled = true;
    try {
      await authLib.setPersistence(auth, remember ? authLib.browserLocalPersistence : authLib.browserSessionPersistence);
      await authLib.signInWithEmailAndPassword(auth, $('#email').value.trim(), pw);
      e.target.reset();   // onAuthStateChanged opens the app
    } catch (ex) {
      err.textContent = cloudError(ex);
    } finally {
      btn.disabled = false;
    }
    return;
  }
  try {
    const stored = localStorage.getItem(KEY.pass);
    if (!stored) {
      if (pw.length < 6) { err.textContent = 'Use at least 6 characters.'; return; }
      if (pw !== $('#pw2').value) { err.textContent = 'Passwords do not match.'; return; }
      localStorage.setItem(KEY.pass, await sha256(pw));
    } else if ((await sha256(pw)) !== stored) {
      err.textContent = 'Wrong password.';
      return;
    }
    (remember ? localStorage : sessionStorage).setItem(KEY.auth, '1');
    e.target.reset();
    startApp();
  } catch {
    err.textContent = 'Something went wrong. Please try again.';
  }
});
$('#logoutBtn').addEventListener('click', async () => {
  localStorage.removeItem(KEY.auth);
  sessionStorage.removeItem(KEY.auth);
  if (CLOUD_ON && auth) await authLib.signOut(auth);
  location.reload();
});

/* ---------- Data layer: cloud when configured, otherwise local ---------- */
function loadLocal() {
  S.items = readLS(KEY.items, []);
  S.orders = readLS(KEY.orders, []);
  S.invoices = readLS(KEY.invoices, []);
  S.bank = readLS(KEY.bank, { accounts: [], defaultId: '' });
  S.store = { ...S.store, ...readLS(KEY.store, {}) };
}
function persist(col) {
  const k = col === 'bank' ? KEY.bank : KEY[col];
  localStorage.setItem(k, JSON.stringify(S[col]));
}
function renderLive() {
  updateBadge();
  if (currentPage() !== 'invoice-new') renderCurrent();
}
function putDoc(col, obj) {
  const arr = S[col];
  const i = arr.findIndex(x => x.id === obj.id);
  const prev = i >= 0 ? arr[i] : null;
  if (i >= 0) arr[i] = obj; else arr.unshift(obj);
  if (db) {
    fsLib.setDoc(fsLib.doc(db, col, obj.id), clean(obj)).catch(err => toast('Sync failed: ' + err.message, true));
  } else {
    try { persist(col); } catch (err) {
      // Storage full or blocked: roll back so the old record (and its photo) stays as it was
      if (i >= 0) arr[i] = prev; else arr.shift();
      throw err;
    }
  }
  renderLive();
}
function removeDoc(col, id) {
  S[col] = S[col].filter(x => x.id !== id);
  if (db) fsLib.deleteDoc(fsLib.doc(db, col, id)).catch(err => toast('Sync failed: ' + err.message, true));
  else persist(col);
  renderLive();
}
function saveBank() {
  if (db) fsLib.setDoc(fsLib.doc(db, 'settings', 'bank'), clean(S.bank)).catch(err => toast('Sync failed: ' + err.message, true));
  else persist('bank');
}
// Loads the Firebase libraries once: app, authentication and the Firestore database
async function loadCloudLibs() {
  if (db) return;
  const appLib = await import(FB + 'firebase-app.js');
  authLib = await import(FB + 'firebase-auth.js');
  fsLib = await import(FB + 'firebase-firestore.js');
  const app = appLib.initializeApp(FIREBASE_CONFIG);
  auth = authLib.getAuth(app);
  db = fsLib.getFirestore(app);
}
// Live listeners start only after a staff member has signed in
function startCloudSync() {
  $('#syncState').textContent = 'Connecting…';
  const onErr = err => { $('#syncState').textContent = 'Offline'; toast('Sync problem: ' + err.message, true); };
  let ordersSeeded = false;   // the first load is not "new orders"
  ['items', 'orders', 'invoices'].forEach(col => {
    fsLib.onSnapshot(fsLib.collection(db, col), snap => {
      if (col === 'orders' && ordersSeeded && snap.docChanges().some(c => c.type === 'added' && c.doc.data().status === 'pending')) toast('🛎️ New order received!');
      if (col === 'orders') ordersSeeded = true;
      S[col] = snap.docs.map(d => ({ ...d.data(), id: d.id }));
      if (col === 'items') localStorage.setItem(KEY.items, JSON.stringify(S.items));
      $('#syncState').textContent = 'Live';
      renderLive();
    }, onErr);
  });
  fsLib.onSnapshot(fsLib.doc(db, 'settings', 'bank'), snap => {
    if (snap.exists()) S.bank = snap.data();
    renderLive();
  }, onErr);
  fsLib.onSnapshot(fsLib.doc(db, 'settings', 'store'), snap => {
    if (snap.exists()) S.store = { ...S.store, ...snap.data() };
    renderLive();
  }, onErr);
}
function cloudError(ex) {
  const code = ex?.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return 'Wrong email or password.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Wait a few minutes and try again.';
  if (code.includes('network')) return 'No internet connection.';
  if (code.includes('user-disabled')) return 'This account has been disabled. Ask the owner.';
  return 'Could not sign in: ' + (ex?.message || 'unknown error');
}
function updateBadge() {
  const n = S.orders.filter(o => ['pending', 'confirmed', 'awaiting'].includes(o.status)).length;
  const b = $('#pendingBadge');
  b.textContent = n;
  b.hidden = n === 0;
  $('#sideBilled').textContent = S.invoices.filter(isCounted).length + ' invoices billed';
  $('#sideItems').textContent = S.items.length + ' items tracked';
}

/* ---------- Routing and shell ---------- */
// sub-pages highlight their parent in the menu
const PARENT = { 'invoice-view': 'invoices', 'bulk-invoice': 'bulk-orders', 'bulk-view': 'bulk-orders', 'item-new': 'inventory' };
const RENDER = {
  dashboard: () => renderDashboard(),
  orders: () => renderOrders(),
  inventory: () => renderInventory(),
  categories: () => renderCategories(),
  'invoice-new': () => renderInvoiceNew(),
  invoices: () => renderInvoices(),
  'invoice-view': () => renderInvoiceView(),
  earnings: () => renderEarnings(),
  'bulk-orders': () => renderBulkList(),
  'bulk-invoice': () => renderBulkInvoice(),
  'bulk-view': () => renderBulkView(),
  clients: () => renderClients(),
  bank: () => renderBank(),
  data: () => renderData(),
  'item-new': () => refreshNewFormGroups()
};
function renderCurrent() { RENDER[currentPage()]?.(); }
function route() {
  const p = currentPage();
  $$('.page').forEach(s => { s.hidden = s.id !== 'page-' + p; });
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === (PARENT[p] || p)));
  $('#viewTitle').textContent = TITLES[p];
  renderCurrent();
}
function go(page) {
  if ((location.hash || '#dashboard').slice(1) === page) route();
  else location.hash = page;
}
function startApp() {
  $('#lock').hidden = true;
  $('#app').hidden = false;
  if (!booted) {
    booted = true;
    loadLocal();
    if (CLOUD_ON) startCloudSync(); else $('#syncState').textContent = 'Local';
  }
  route();
}
function showLock() {
  $('#app').hidden = true;
  $('#lock').hidden = false;
  setupLockForm();
}
window.addEventListener('hashchange', () => { if (booted) route(); });

/* ============================================================
   SALES (ported from the JeweloraCraft warehouse, JSK look)
   New order -> bill saved as "waiting for payment" -> WhatsApp
   -> Mark Confirmed (stock is taken, variant by variant) -> shipping.
   Multi-client orders take stock at once. Old bills count as confirmed.
   ============================================================ */
const optKey = s => String(s || '').trim().toLowerCase();
const isCounted = i => !i.waStatus || i.waStatus === 'confirmed';   // counts in totals and stock
const pendingOrder = o => ['pending', 'confirmed', 'awaiting'].includes(o.status);
const findItem = id => S.items.find(x => x.id === id) || null;
const hasQty = o => !!o && o.qty != null && o.qty !== '' && isFinite(Number(o.qty));
const variantText = l => [l.packPick, l.sizePick, l.colorPick].filter(Boolean).join(' · ');
const optOfItem = (it, kind, pick) => {
  const list = kind === 'pack' ? it.packOptions : kind === 'size' ? it.sizeOptions : it.colorOptions;
  return (list || []).find(o => optKey(o.label) === optKey(pick)) || null;
};
const clientKey = i => String(i.client?.phone || i.client?.name || '').toLowerCase();
const dayOf = iso => karachiDate(iso);                                   // YYYY-MM-DD in Karachi
const dayIso = day => (day ? new Date(day + 'T12:00:00+05:00').toISOString() : new Date().toISOString());
const newLine = () => ({ itemId: null, name: '', qty: 1, rate: 0, packPick: '', sizePick: '', colorPick: '', variant: '' });
let viewId = null;         // bill shown on the bill page
let bulkViewId = null;     // multi-client order shown on its page
let histFilter = null;     // Invoice History filter: { client, name } or { month }
let earnFrom = '', earnTo = '';

// price of one piece: a colour, then a size, then a pack with its own price; otherwise the item price
function unitPriceFor(it, l) {
  for (const [kind, pick] of [['color', l.colorPick], ['size', l.sizePick], ['pack', l.packPick]]) {
    const o = optOfItem(it, kind, pick);
    if (o && Number(o.price) > 0) return round2(Number(o.price));
  }
  return round2(Number(it.basePrice) || 0);
}
// stock moves: sign -1 takes the lines out (item total, chosen size, chosen colour), +1 puts them back
function moveStock(lines, sign) {
  const changed = new Map();
  (lines || []).forEach(l => {
    if (!l.itemId) return;
    const it = changed.get(l.itemId) || clean(findItem(l.itemId) || {});
    if (!it.id) return;
    const q = Number(l.qty) || 0;
    it.stock = Math.max(0, (Number(it.stock) || 0) + sign * q);
    [['sizeOptions', l.sizePick], ['colorOptions', l.colorPick]].forEach(([key, pick]) => {
      const o = (it[key] || []).find(x => optKey(x.label) === optKey(pick));
      if (o && hasQty(o)) o.qty = Math.max(0, Number(o.qty) + sign * q);
    });
    changed.set(l.itemId, it);
  });
  changed.forEach(it => putDoc('items', it));
}
function nextBillNo() { return Math.max(1000, ...S.invoices.map(i => Number(i.billNo) || 0)) + 1; }
function totalsOf(lines, delivery, discount) {
  const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0));
  const del = Math.max(0, Number(delivery) || 0), disc = Math.max(0, Number(discount) || 0);
  return { subtotal, delivery: del, discount: disc, adjustments: 0, total: round2(Math.max(0, subtotal + del - disc)) };
}
function currentBill(id) { return S.invoices.find(i => i.id === id) || null; }
function orderOfBill(inv) { return inv.orderId ? S.orders.find(o => o.id === inv.orderId) || null : null; }
function billStatus(inv) {
  if (inv.waStatus === 'awaiting') return { label: 'Waiting for payment', cls: 'low' };
  if (inv.waStatus === 'cancelled') return { label: 'Cancelled', cls: 'cancel' };
  if (inv.waStatus === 'confirmed') return { label: 'Confirmed', cls: 'sent' };
  return { label: 'Billed', cls: 'sent' };
}
function defaultAccount() {
  const acc = S.bank.accounts || [];
  return acc.find(a => a.id === S.bank.defaultId) || acc[0] || null;
}
// drops double blank lines so the message reads neatly
const textOf = arr => arr.filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n');
const itemsText = lines => lines.map(l => `${l.name}${l.variant ? ' (' + l.variant + ')' : ''} x${l.qty}`).join(', ');
function bankText(acc) {
  if (!acc) return '';
  return [
    `Account title: ${acc.title || ''}`, `Bank: ${acc.bankName || ''}`, `Account no: ${acc.accountNo || ''}`, `IBAN: ${acc.iban || ''}`,
    acc.wallet ? `Wallet: ${acc.wallet}` : ''
  ].filter(Boolean).join('\n');
}
// the bill travels inside the link (bill.html shows it; no server needed)
function billLink(inv) {
  const o = {
    n: 'JSK-' + inv.billNo, d: dayOf(inv.createdAt).replace(/-/g, ''), c: inv.client?.name || '', a: inv.client?.address || '',
    l: inv.lines.map(l => [l.name, l.variant || '', l.qty, l.rate, l.itemId || '', findItem(l.itemId)?.unit === 'len' ? 'm' : 'pc']),
    t: inv.total, v: Number(inv.delivery) || 0, x: Number(inv.discount) || 0,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(o));
  let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); });
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const origin = /^https?:/.test(location.origin) ? location.origin : '';
  return origin + '/bill.html#' + b64;
}
function orderMessage(inv, withLink) {
  return textOf([
    `Assalam o Alaikum ${inv.client?.name || ''},`,
    'Thank you for ordering from JSK Creation.',
    '',
    `Bill no. ${inv.billNo}`,
    `Items: ${itemsText(inv.lines)}`,
    `Total: ${fmt(inv.total)}`,
    '',
    withLink ? 'Your bill (open the link to see it):' : 'Your bill is attached as a PDF.',
    withLink ? billLink(inv) : '',
    '',
    `To confirm your order, please pay ${fmt(inv.total)} to this account:`,
    bankText(defaultAccount()),
    '',
    'After paying, send us the payment screenshot here. Once we receive the payment, your order is confirmed and we will send you the shipping details.',
    '',
    'To cancel the order, just reply "Cancel".'
  ]);
}
function shippingMessage(inv) {
  return textOf([
    `Assalam o Alaikum ${inv.client?.name || ''},`,
    'We have received your payment and your order is confirmed.',
    '',
    `Bill no. ${inv.billNo}`,
    `Total: ${fmt(inv.total)}`,
    inv.client?.address ? `Delivery address: ${inv.client.address}` : '',
    '',
    'Your order is being packed. We will send you the shipping and tracking details here soon.',
    '',
    'Thank you for shopping with JSK Creation.'
  ]);
}
// must run directly inside a click (no await before it), or the browser blocks the WhatsApp tab
function openChat(phone, text) {
  const num = normalizePhone(phone);
  if (!num) { toast('This client has no valid WhatsApp number. Edit the bill to add it.', true); return false; }
  const w = window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(text), '_blank');
  if (!w) { toast('The browser blocked WhatsApp. Allow pop-ups for this site and press again.', true); return false; }
  return true;
}
function canSharePdf() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] })); }
  catch { return false; }
}
function sendOnWhatsApp(inv) {
  if (!defaultAccount()) toast('Add a bank account under Bank Details, so the message shows where to pay.', true);
  if (openChat(inv.client?.phone, orderMessage(inv, true))) markSent(inv);
}
async function sendWithPdf(inv) {
  if (!defaultAccount()) toast('Add a bank account under Bank Details first.', true);
  try {
    const doc = await billPdf(inv);
    const name = `JSK-Bill-${inv.billNo}.pdf`;
    const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: orderMessage(inv, false) });   // phone: the share sheet attaches the PDF
      markSent(inv);
    } else {
      doc.save(name);                                                             // computer: download, then attach in the chat
      if (openChat(inv.client?.phone, orderMessage(inv, false))) {
        markSent(inv);
        toast('PDF downloaded. Attach it in the WhatsApp chat with the 📎 button.');
      }
    }
  } catch (ex) {
    if (ex?.name !== 'AbortError') toast('Could not send: ' + (ex?.message || 'unknown error'), true);
  }
}

/* ---------- Dashboard ---------- */
function renderDashboard() {
  const counted = S.invoices.filter(isCounted);
  const revenue = round2(counted.reduce((s, i) => s + (Number(i.total) || 0), 0));
  const newOrders = S.orders.filter(pendingOrder).length;
  const stockValue = round2(S.items.reduce((s, i) => s + (Number(i.stock) || 0) * (Number(i.basePrice) || 0), 0));
  const low = S.items.filter(i => (Number(i.stock) || 0) <= 6);
  const recent = [...S.invoices].sort(byNewest).slice(0, 5);
  $('#page-dashboard').innerHTML = `
    <div class="panel hero" data-go="earnings">
      <span class="muted">Total revenue</span>
      <b class="hero-value">${fmt(revenue)}</b>
      <span class="muted">See monthly earnings →</span>
    </div>
    <div class="cards">
      <div class="stat" data-go="orders">New orders<b>${newOrders}</b></div>
      <div class="stat">Items tracked<b>${S.items.length}</b></div>
      <div class="stat">Stock value<b>${fmt(stockValue)}</b></div>
      <div class="stat" data-go="invoices">Bills billed<b>${counted.length}</b></div>
    </div>
    <div class="panel"><h2>Recent bills</h2>${invoiceTable(recent, false)}</div>
    <div class="panel"><h2>Low stock (6 or less)</h2>
      ${low.length ? `<ul>${low.slice(0, 10).map(i => `<li>${esc(i.name)}: ${i.stock ?? 0} left</li>`).join('')}</ul>` : '<p class="muted">Nothing running low.</p>'}
    </div>`;
}

/* ---------- New Orders (from the store) ---------- */
function billForOrder(o) {
  const existing = o.invoiceId && currentBill(o.invoiceId);
  if (existing && existing.waStatus === 'awaiting') return existing;
  const c = o.customer || {};
  const lines = (o.lines || []).map(l => {
    const qty = Math.max(1, Number(l.qty) || 1), rate = round2(Number(l.price) || 0);
    return { itemId: l.itemId || null, name: String(l.name || ''), variant: variantText(l) || String(l.variant || ''),
      packPick: l.packPick || '', sizePick: l.sizePick || '', colorPick: l.colorPick || '', qty, rate, amount: round2(qty * rate) };
  });
  const inv = {
    id: uid(), billNo: nextBillNo(), createdAt: new Date().toISOString(),
    client: { name: c.name || '', phone: c.phone || '', address: [c.address, c.city].filter(Boolean).join(', ') },
    lines, ...totalsOf(lines, 0, 0), sentOn: null, orderId: o.id, waStatus: 'awaiting', source: 'order'
  };
  putDoc('invoices', inv);
  putDoc('orders', { ...o, status: 'awaiting', invoiceId: inv.id });
  return inv;
}
function orderCard(o) {
  const c = o.customer || {};
  const inv = o.invoiceId ? currentBill(o.invoiceId) : null;
  const label = { pending: 'New', confirmed: 'New', awaiting: 'Waiting for payment', billed: 'Confirmed', cancelled: 'Cancelled', dismissed: 'Dismissed' }[o.status] || o.status;
  const cls = o.status === 'billed' ? 'sent' : (o.status === 'cancelled' || o.status === 'dismissed') ? 'cancel' : 'low';
  const b = (act, text, extra = '') => `<button class="btn sm ${extra}" data-order-act="${act}" data-id="${esc(o.id)}">${text}</button>`;
  let actions = '';
  if (o.status === 'pending' || o.status === 'confirmed') {
    actions = b('bill', '💬 Send on WhatsApp', 'gold') + (canSharePdf() ? b('bill-pdf', '📎 Send with PDF') : '') + b('dismiss', 'Dismiss');
  } else if (o.status === 'awaiting') {
    actions = `<span class="muted">Waiting for payment</span>` + b('resend', '🔁 Resend', 'gold')
      + (canSharePdf() ? b('resend-pdf', '📎 Resend with PDF') : '') + b('confirm', 'Mark Confirmed') + b('cancel', 'Mark Cancelled');
  } else if (o.status === 'billed') {
    actions = b('ship', '📦 Send Shipping Details', 'gold') + (inv ? b('view', 'View bill') : '');
  }
  return `
    <article class="order">
      <header>
        <strong class="mono">#${refOf(o.id)}</strong>
        <span class="muted">${karachiDateTime(o.createdAt)}</span>
        <span>${o.hasPreorder ? '<span class="pill">Pre-order</span> ' : ''}<span class="pill ${cls}">${label}</span></span>
      </header>
      <div>
        <strong>${esc(c.name)}</strong> · <span class="mono">${esc(c.phone)}</span><br>
        <span class="muted">${esc(c.address)}${c.city ? ', ' + esc(c.city) : ''}</span>
        ${c.notes ? `<br><em class="muted">${esc(c.notes)}</em>` : ''}
      </div>
      <table><tbody>
        ${(o.lines || []).map(l => `<tr>
          <td>${esc(l.name)}<div class="muted">${esc(variantText(l) || l.variant || '')}</div></td>
          <td class="num">${l.qty} ×</td>
          <td class="num">${fmt(l.price)}</td></tr>`).join('')}
      </tbody></table>
      <div class="total right">${fmt(o.total)}</div>
      <div class="btn-row">${actions}${b('delete', '🗑 Delete', 'danger')}</div>
    </article>`;
}
function renderOrders() {
  const active = S.orders.filter(pendingOrder).sort(byNewest);
  const done = S.orders.filter(o => !pendingOrder(o)).sort(byNewest);
  const bank = defaultAccount();
  $('#page-orders').innerHTML = `
    <div class="panel">
      <p class="muted">Press <b>Send on WhatsApp</b>: the bill is saved as waiting for payment and WhatsApp opens with the bill link and your bank details. When the payment screenshot arrives, press <b>Mark Confirmed</b>. The stock is taken at that point.</p>
      <p class="muted">Bank account in messages: ${bank ? `<b>${esc(bank.label)}</b>` : '<b>none yet</b> — add one under Bank Details'}</p>
      ${S.orders.length ? '<div class="btn-row"><button class="btn sm danger" id="deleteAllOrders">🗑 Delete all orders (' + S.orders.length + ')</button></div>' : ''}
    </div>
    <div class="orders">${active.map(orderCard).join('') || '<p class="muted">No new orders right now.</p>'}</div>
    <details class="panel" style="margin-top:18px"><summary>Done (${done.length})</summary>
      <div class="orders" style="margin-top:12px">${done.map(orderCard).join('') || '<p class="muted">Nothing here yet.</p>'}</div>
    </details>`;
}
$('#page-orders').addEventListener('click', (e) => {
  if (e.target.id === 'deleteAllOrders') {
    if (!confirm('Delete ALL ' + S.orders.length + ' orders? Bills already made are kept.')) return;
    S.orders.slice().forEach(o => removeDoc('orders', o.id));
    toast('All orders deleted');
    return;
  }
  const b = e.target.closest('[data-order-act]');
  if (!b) return;
  const o = S.orders.find(x => x.id === b.dataset.id);
  if (!o) return;
  const inv = o.invoiceId ? currentBill(o.invoiceId) : null;
  switch (b.dataset.orderAct) {
    case 'bill': sendOnWhatsApp(billForOrder(o)); break;
    case 'bill-pdf': sendWithPdf(billForOrder(o)); break;
    case 'resend': if (inv) sendOnWhatsApp(inv); break;
    case 'resend-pdf': if (inv) sendWithPdf(inv); break;
    case 'confirm': if (inv) confirmBill(inv); break;
    case 'cancel': if (inv) cancelBill(inv); break;
    case 'ship': if (inv && openChat(inv.client?.phone, shippingMessage(inv))) markSent(inv); break;
    case 'dismiss': putDoc('orders', { ...o, status: 'dismissed' }); toast('Order dismissed'); break;
    case 'view': if (inv) { viewId = inv.id; go('invoice-view'); } break;
    case 'delete':
      if (!confirm('Delete this order from ' + (o.customer?.name || 'customer') + '? This cannot be undone.')) return;
      removeDoc('orders', o.id);
      toast('Order deleted');
      break;
  }
});

/* ---------- Bill status changes ---------- */
// payment received: take the stock now (variant by variant) and mark the order billed
function confirmBill(inv) {
  const cur = currentBill(inv.id);
  if (!cur || cur.waStatus !== 'awaiting') { toast('This bill is already ' + (cur?.waStatus || 'billed') + '.', true); return; }
  moveStock(cur.lines, -1);
  putDoc('invoices', { ...cur, waStatus: 'confirmed' });
  const o = orderOfBill(cur);
  if (o) putDoc('orders', { ...o, status: 'billed' });
  toast('Payment confirmed. Stock updated.');
}
function cancelBill(inv) {
  const cur = currentBill(inv.id);
  if (!cur || cur.waStatus !== 'awaiting') { toast('Only a bill waiting for payment can be cancelled.', true); return; }
  if (!confirm('Mark this bill as cancelled?')) return;
  putDoc('invoices', { ...cur, waStatus: 'cancelled' });
  const o = orderOfBill(cur);
  if (o) putDoc('orders', { ...o, status: 'cancelled' });
  toast('Cancelled.');
}
function deleteBill(id) {
  const inv = currentBill(id);
  if (!inv) return;
  if (!confirm(`Delete bill ${inv.billNo} (${inv.client?.name || ''})?${isCounted(inv) ? '\nIts items go back into stock.' : ''}\nThis cannot be undone.`)) return;
  if (isCounted(inv)) moveStock(inv.lines, +1);
  const o = orderOfBill(inv);
  if (o) putDoc('orders', { ...o, status: 'pending', invoiceId: null });
  removeDoc('invoices', id);
  if (viewId === id) viewId = null;
  toast('Bill deleted.');
  if (currentPage() === 'invoice-view') go('invoices');
}

/* ---------- Bill page ---------- */
function renderInvoiceView() {
  const inv = currentBill(viewId);
  const page = $('#page-invoice-view');
  if (!inv) {
    page.innerHTML = '<div class="panel"><p class="muted">This bill was not found.</p><button class="btn" data-go="invoices">Back to invoice history</button></div>';
    return;
  }
  const st = billStatus(inv);
  const id = esc(inv.id);
  const acts = [];
  if (inv.waStatus === 'awaiting') {
    acts.push(`<button class="btn gold" data-bill-act="wa" data-id="${id}">💬 Send on WhatsApp</button>`);
    if (canSharePdf()) acts.push(`<button class="btn" data-bill-act="pdf" data-id="${id}">📎 Send with PDF</button>`);
    acts.push(`<button class="btn gold" data-bill-act="confirm" data-id="${id}">✔ Mark Confirmed</button>`);
    acts.push(`<button class="btn" data-bill-act="cancel" data-id="${id}">Mark Cancelled</button>`);
  } else if (inv.waStatus === 'confirmed' || !inv.waStatus) {
    acts.push(`<button class="btn gold" data-bill-act="wa" data-id="${id}">💬 Send on WhatsApp</button>`);
    if (canSharePdf()) acts.push(`<button class="btn" data-bill-act="pdf" data-id="${id}">📎 Send with PDF</button>`);
    if (inv.waStatus === 'confirmed') acts.push(`<button class="btn gold" data-bill-act="ship" data-id="${id}">📦 Send Shipping Details</button>`);
  }
  acts.push(`<button class="btn" data-bill-act="edit" data-id="${id}">Edit</button>`);
  acts.push(`<button class="btn" data-bill-act="download" data-id="${id}">⬇ Download PDF</button>`);
  acts.push(`<button class="btn" data-bill-act="print">Print</button>`);
  acts.push(`<button class="btn danger" data-bill-act="delete" data-id="${id}">Delete</button>`);

  const acc = defaultAccount();
  const rows = inv.lines.map((l, i) => {
    const it = l.itemId ? findItem(l.itemId) : null;
    const pic = thumbFor(it, l.variant);
    const pill = l.variant && l.variant !== 'Standard' ? `<span class="pill">${esc(l.variant.replace(/ · /g, ' + '))}</span>` : '';
    return `<tr>
      <td class="c col-sno">${i + 1}</td>
      <td>${pic ? `<img class="thumb" src="${pic}" alt="">` : '<span class="thumb"></span>'}${esc(l.name)}${pill}</td>
      <td class="qty">${l.qty} ${it?.unit === 'len' ? 'm' : 'pc'}</td>
      <td class="num col-price">${fmt(l.rate)}</td>
      <td class="num">${fmt(l.amount)}</td></tr>`;
  }).join('');
  page.innerHTML = `
    <div class="panel bill-bar no-print">
      <div>
        <span class="pill ${st.cls}">${st.label}</span>
        ${inv.sentOn ? ` <span class="muted">Sent ${karachiDateTime(inv.sentOn)}</span>` : ''}
      </div>
      <div class="btn-row">${acts.join('')}</div>
    </div>
    <div class="bsheet" id="billSheet">
      <div class="bs-top">
        <img src="logo-mark.png" alt="JSK">
        <div class="bs-inv">Invoice No.<b>JSK-${esc(inv.billNo)}</b>Date: ${esc(prettyDate(inv.createdAt))}</div>
      </div>
      <div class="bs-dots"></div>
      <h2 class="bs-client">${esc(inv.client?.name || 'Customer')}</h2>
      ${inv.client?.address ? `<div class="bs-addr">${esc(inv.client.address)}</div>` : ''}
      <div class="bs-scroll"><table class="bs-table">
        <thead><tr><th class="c col-sno">S.No</th><th>Item</th><th class="r">Quantity</th><th class="r col-price">Price</th><th class="r">Amount</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <div class="bs-totals">
        <div><span>Items subtotal</span><b>${fmt(inv.subtotal)}</b></div>
        ${inv.discount ? `<div><span>Discount</span><b>− ${fmt(inv.discount)}</b></div>` : ''}
        ${inv.delivery ? `<div><span>Delivery charges</span><b>${fmt(inv.delivery)}</b></div>` : ''}
        <div class="bs-grand"><span>Total price</span><strong>${fmt(inv.total)}</strong></div>
      </div>
      <div class="bs-foot"><span>JSK CREATION</span><span>Beads &amp; Jewellery Supply</span></div>
    </div>
    ${acc ? `<details class="panel no-print bank-note"><summary>Bank details sent on WhatsApp</summary><pre>${esc(bankText(acc))}</pre></details>` : ''}`;
}
$('#page-invoice-view').addEventListener('click', (e) => {
  const b = e.target.closest('[data-bill-act]');
  if (!b) return;
  const inv = currentBill(b.dataset.id || viewId);
  switch (b.dataset.billAct) {
    case 'print': window.print(); return;
    case 'delete': deleteBill(viewId); return;
  }
  if (!inv) return;
  switch (b.dataset.billAct) {
    case 'wa': sendOnWhatsApp(inv); break;
    case 'pdf': sendWithPdf(inv); break;
    case 'confirm': confirmBill(inv); break;
    case 'cancel': cancelBill(inv); break;
    case 'ship': if (openChat(inv.client?.phone, shippingMessage(inv))) markSent(inv); break;
    case 'edit': openBillEdit(inv.id); break;
    case 'download':
      billPdf(inv).then(doc => doc.save(`JSK-${inv.billNo}.pdf`))
        .catch(err => toast('Could not make the PDF: ' + (err.message || 'unknown error'), true));
      break;
  }
});

/* ---------- Invoice History ---------- */
function showHistory(filter) { histFilter = filter || null; go('invoices'); }
function invoiceTable(list, full) {
  if (!list.length) return '<p class="muted">No bills here yet.</p>';
  return `<div style="overflow-x:auto"><table>
    <thead><tr><th>Bill</th><th>Date</th><th>Client</th><th class="num">Total</th><th>Status</th><th></th></tr></thead>
    <tbody>${list.map(i => {
      const st = billStatus(i);
      return `<tr>
        <td class="mono">${esc(i.billNo)}</td>
        <td>${karachiDate(i.createdAt)}</td>
        <td>${esc(i.client?.name || '')}<div class="muted mono">${esc(i.client?.phone || '')}</div></td>
        <td class="num">${fmt(i.total)}</td>
        <td><span class="pill ${st.cls}">${st.label}</span>${i.sentOn ? ' <span class="pill sent">Sent</span>' : ''}</td>
        <td style="white-space:nowrap">
          <button class="btn sm" data-view-bill="${esc(i.id)}">View</button>
          ${full ? `<button class="btn sm" data-edit-bill="${esc(i.id)}">Edit</button>
          <button class="btn sm danger" data-del-bill="${esc(i.id)}">Delete</button>` : ''}
        </td></tr>`;
    }).join('')}</tbody></table></div>`;
}
function renderInvoices() {
  const prevQ = $('#invoiceSearch')?.value || '';
  const f = histFilter;
  $('#page-invoices').innerHTML = `
    <div class="toolbar">
      <input id="invoiceSearch" type="search" placeholder="Search bill no., client or phone" aria-label="Search bills" value="${esc(prevQ)}">
      ${f ? '<button class="btn sm" data-clear-filter>Show all</button>' : ''}
      <button class="btn gold" data-new-bill>+ Add invoice</button>
    </div>
    ${f ? `<p class="muted">Showing: ${esc(f.month ? monthLabel(f.month) : f.name)}</p>` : ''}
    <div id="invoiceList"></div>`;
  drawInvoiceList();
}
function drawInvoiceList() {
  const el = $('#invoiceList');
  if (!el) return;
  const q = ($('#invoiceSearch')?.value || '').trim().toLowerCase();
  const f = histFilter;
  const list = S.invoices
    .filter(i => !f || (f.month ? dayOf(i.createdAt).startsWith(f.month) : clientKey(i) === f.client))
    .filter(i => !q || (String(i.billNo) + ' ' + (i.client?.name || '') + ' ' + (i.client?.phone || '')).toLowerCase().includes(q))
    .sort(byNewest);
  el.innerHTML = `<div class="panel">${invoiceTable(list, true)}</div>`;
}
$('#page-invoices').addEventListener('input', (e) => { if (e.target.id === 'invoiceSearch') drawInvoiceList(); });

/* ---------- Edit a bill (opens the New Invoice page) ---------- */
function openBillEdit(id) {
  const inv = currentBill(id);
  if (!inv) return;
  draft = {
    client: { name: inv.client?.name || '', phone: inv.client?.phone || '', address: inv.client?.address || '', date: dayOf(inv.createdAt) },
    lines: inv.lines.map(l => ({ ...l })),
    delivery: Number(inv.delivery) || 0, discount: Number(inv.discount) || 0,
    editId: inv.id, activeLine: null
  };
  go('invoice-new');
}

/* ---------- New Invoice (item search, variants, stock) ---------- */
function lineRowHTML(l, i) {
  const it = l.itemId ? findItem(l.itemId) : null;
  const term = optKey(l.name);
  let list = '';
  if (draft.activeLine === i) {
    const hits = S.items.filter(x => !term || optKey(x.name).includes(term)).slice(0, 8);
    const quick = l.name.trim() && !S.items.some(x => optKey(x.name) === term)
      ? `<button type="button" class="combo-opt add" data-quick-add="${i}" data-quick-name="${esc(l.name.trim())}"><span>+ Add “${esc(l.name.trim())}” as a new item</span></button>` : '';
    list = hits.map(x => `<button type="button" class="combo-opt" data-pick-line="${i}" data-pick-id="${esc(x.id)}"><span>${esc(x.name)}</span><small>${fmt(x.basePrice)} · stock ${x.stock ?? 0}</small></button>`).join('') + quick
      || '<div class="combo-empty">Type to search items…</div>';
  }
  const sel = (kind, label, opts, pick) => (opts && opts.length) ? `
    <select data-opt="${i}" data-kind="${kind}" aria-label="${label}">
      <option value="">${label}: choose</option>
      ${opts.map(o => {
        const out = hasQty(o) && Number(o.qty) <= 0 && optKey(o.label) !== optKey(pick);
        return `<option value="${esc(o.label)}" ${optKey(o.label) === optKey(pick) ? 'selected' : ''} ${out ? 'disabled' : ''}>${esc(o.label)}${Number(o.price) > 0 ? ' · ' + fmt(o.price) : ''}${hasQty(o) ? (out ? ' — out of stock' : ' — ' + Number(o.qty) + ' pcs') : ''}</option>`;
      }).join('')}
    </select>` : '';
  const colour = it && l.colorPick ? optOfItem(it, 'color', l.colorPick) : null;
  const pic = colour?.thumb ? `<img class="line-pic" src="${esc(colour.thumb)}" alt="">` : '';
  const opts = it ? `<div class="inv-opts">${pic}${sel('pack', 'Pack', it.packOptions, l.packPick)}${sel('size', 'Size', it.sizeOptions, l.sizePick)}${sel('color', 'Colour', it.colorOptions, l.colorPick)}
    <button type="button" class="btn-link" data-edit-item="${esc(it.id)}">✎ Edit item</button></div>` : '';
  return `<div class="inv-line inv-grid" data-row="${i}">
    <div class="combo">
      <input data-line-name="${i}" value="${esc(l.name)}" placeholder="Type item name…" autocomplete="off" aria-label="Item">
      ${draft.activeLine === i ? `<div class="combo-list">${list}</div>` : ''}
    </div>
    <label class="lc" data-label="Qty"><input type="number" min="1" step="1" data-line-qty="${i}" value="${l.qty}"></label>
    <label class="lc" data-label="Price (Rs.)"><input type="number" min="0" step="0.01" data-line-rate="${i}" value="${Number(l.rate) || 0}"></label>
    <div class="num lc" data-label="Amount" data-line-amt="${i}">${fmt(l.qty * l.rate)}</div>
    <div class="lc-x"><button type="button" class="btn sm danger" data-rm-line="${i}" aria-label="Remove item">×</button></div>
    ${opts}
  </div>`;
}
function drawLines(focusIdx, pos) {
  const body = $('#lineBody');
  if (!body) return;
  body.innerHTML = draft.lines.map(lineRowHTML).join('');
  updateDraftTotals();
  if (focusIdx != null) {
    const el = body.querySelector(`[data-line-name="${focusIdx}"]`);
    if (el) { el.focus(); if (pos != null) { try { el.setSelectionRange(pos, pos); } catch {} } }
  }
}
function updateDraftTotals() {
  const el = $('#draftTotals');
  if (!el) return;
  const sub = round2(draft.lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0));
  const del = Math.max(0, Number(draft.delivery) || 0), disc = Math.max(0, Number(draft.discount) || 0);
  const total = round2(Math.max(0, sub + del - disc));
  el.innerHTML = `<span>Subtotal ${fmt(sub)}</span><span>Delivery ${fmt(del)}</span><span>Discount −${fmt(disc)}</span><span class="grand">Total ${fmt(total)}</span>`;
}
function pickItemOnLine(i, id) {
  const it = findItem(id), l = draft.lines[i];
  if (!it || !l) return;
  Object.assign(l, { itemId: it.id, name: it.name, packPick: '', sizePick: '', colorPick: '', variant: '' });
  l.rate = unitPriceFor(it, l);
  draft.activeLine = null;
  drawLines();
}
// a name that is not in the warehouse yet: made as an item at once, then its details are completed in the item form
function quickAddItem(i, name) {
  const it = { id: uid(), name: name.trim(), group: catList()[0]?.name || '', sub: '', basePrice: 0, stock: 0, unit: null,
    art: 'flat', colors: ['#B8842E', '#E7C878'], tag: '', preorder: false, desc: '' };
  putDoc('items', it);
  pickItemOnLine(i, it.id);
  openItemModal(it.id);
  toast('Item added. Complete its price, photos and variants in the form.');
}
function cleanDraftLines() {
  const rows = draft.lines.filter(l => (l.name || '').trim() || l.itemId);
  if (!rows.length) { toast('Add at least one item.', true); return null; }
  if (rows.some(l => !(l.name || '').trim())) { toast('Every item needs a name.', true); return null; }
  return rows.map(l => {
    const qty = Math.max(1, Math.floor(Number(l.qty)) || 1), rate = round2(Math.max(0, Number(l.rate) || 0));
    return { itemId: l.itemId || null, name: l.name.trim(), variant: variantText(l) || l.variant || '',
      packPick: l.packPick || '', sizePick: l.sizePick || '', colorPick: l.colorPick || '', qty, rate, amount: round2(qty * rate) };
  });
}
function renderInvoiceNew() {
  if (!draft.lines.length) draft.lines.push(newLine());
  if (!draft.client.date) draft.client.date = dayOf(new Date().toISOString());
  const d = draft, editing = !!d.editId;
  const editingBill = editing ? currentBill(d.editId) : null;
  $('#page-invoice-new').innerHTML = `
    <div class="panel"><h2>${editing ? 'Edit bill ' + esc(editingBill?.billNo || '') : 'Client'}</h2>
      <div class="form-grid">
        <label>Name<input data-cf="name" value="${esc(d.client.name)}"></label>
        <label>Phone<input data-cf="phone" value="${esc(d.client.phone)}" placeholder="03XX-XXXXXXX"></label>
        <label>Bill date<input type="date" data-cf="date" value="${esc(d.client.date)}"></label>
        <label class="full">Delivery address<input data-cf="address" value="${esc(d.client.address)}"></label>
      </div>
    </div>
    <div class="panel"><h2>Items</h2>
      <p class="muted">Search an item, then choose its pack, size or colour. Stock is taken when the payment is confirmed.</p>
      <div class="inv-head inv-grid"><span>Item</span><span>Qty</span><span>Price (Rs.)</span><span>Amount</span><span></span></div>
      <div id="lineBody"></div>
      <button type="button" class="btn sm" id="addLine">+ Add another item</button>
    </div>
    <div class="panel"><h2>Charges</h2>
      <div class="form-grid">
        <label>Delivery charges (Rs.)<input type="number" min="0" step="0.01" data-tf="delivery" value="${d.delivery || 0}"></label>
        <label>Discount (Rs.)<input type="number" min="0" step="0.01" data-tf="discount" value="${d.discount || 0}"></label>
      </div>
      <div class="totals" id="draftTotals"></div>
    </div>
    <div class="btn-row">
      ${editing ? '<button class="btn" id="draftCancel">Cancel</button>' : '<button class="btn" id="draftClear">Clear</button>'}
      <button class="btn gold" id="draftGenerate">${editing ? 'Save changes' : 'Generate bill'}</button>
    </div>`;
  drawLines();
}
$('#page-invoice-new').addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.cf) { draft.client[t.dataset.cf] = t.value; return; }
  if (t.dataset.tf) { draft[t.dataset.tf] = Math.max(0, Number(t.value) || 0); updateDraftTotals(); return; }
  if (t.dataset.lineName !== undefined) {
    const i = +t.dataset.lineName, l = draft.lines[i];
    if (!l) return;
    Object.assign(l, { name: t.value, itemId: null, packPick: '', sizePick: '', colorPick: '', variant: '' });
    draft.activeLine = i;
    drawLines(i, t.selectionStart);
    return;
  }
  if (t.dataset.lineQty !== undefined) {
    const i = +t.dataset.lineQty, l = draft.lines[i];
    if (!l) return;
    l.qty = Math.max(1, parseInt(t.value, 10) || 1);
    const amt = $(`[data-line-amt="${i}"]`); if (amt) amt.textContent = fmt(l.qty * l.rate);
    updateDraftTotals();
    return;
  }
  if (t.dataset.lineRate !== undefined) {
    const i = +t.dataset.lineRate, l = draft.lines[i];
    if (!l) return;
    l.rate = Math.max(0, Number(t.value) || 0);
    const amt = $(`[data-line-amt="${i}"]`); if (amt) amt.textContent = fmt(l.qty * l.rate);
    updateDraftTotals();
  }
});
$('#page-invoice-new').addEventListener('focusin', (e) => {
  const t = e.target;
  if (t.dataset.lineName === undefined) return;
  const i = +t.dataset.lineName;
  if (draft.activeLine !== i) { draft.activeLine = i; drawLines(i, t.selectionStart); }
});
$('#page-invoice-new').addEventListener('focusout', (e) => {
  const t = e.target;
  if (t.dataset.lineName === undefined) return;
  const i = +t.dataset.lineName;
  setTimeout(() => {
    const ae = document.activeElement;
    if (ae && ae.dataset && ae.dataset.lineName === String(i)) return;
    if (draft.activeLine === i) { draft.activeLine = null; drawLines(); }
  }, 180);
});
$('#page-invoice-new').addEventListener('mousedown', (e) => {
  const pick = e.target.closest('[data-pick-id]');
  if (pick) { e.preventDefault(); pickItemOnLine(+pick.dataset.pickLine, pick.dataset.pickId); return; }
  const quick = e.target.closest('[data-quick-add]');
  if (quick) { e.preventDefault(); quickAddItem(+quick.dataset.quickAdd, quick.dataset.quickName); }
});
$('#page-invoice-new').addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.opt === undefined) return;
  const l = draft.lines[+t.dataset.opt], it = l && findItem(l.itemId);
  if (!l || !it) return;
  l[t.dataset.kind + 'Pick'] = t.value;
  l.variant = '';
  l.rate = unitPriceFor(it, l);
  drawLines();
});
$('#page-invoice-new').addEventListener('click', (e) => {
  const t = e.target;
  const rm = t.closest('[data-rm-line]');
  if (rm) {
    draft.lines.splice(+rm.dataset.rmLine, 1);
    if (!draft.lines.length) draft.lines.push(newLine());
    draft.activeLine = null;
    drawLines();
    return;
  }
  if (t.closest('#addLine')) {
    draft.lines.push(newLine());
    draft.activeLine = draft.lines.length - 1;
    drawLines(draft.activeLine);
    return;
  }
  if (t.closest('#draftClear')) { draft = freshDraft(); renderInvoiceNew(); return; }
  if (t.closest('#draftCancel')) { draft = freshDraft(); go('invoices'); return; }
  if (t.closest('#draftGenerate')) generateBill();
});
function generateBill() {
  const lines = cleanDraftLines();
  if (!lines) return;
  const c = draft.client;
  if (!(c.name || '').trim()) { toast('Enter the client name.', true); return; }
  const t = totalsOf(lines, draft.delivery, draft.discount);
  const client = { name: c.name.trim(), phone: (c.phone || '').trim(), address: (c.address || '').trim() };
  if (draft.editId) {
    const cur = currentBill(draft.editId);
    if (!cur) { toast('This bill no longer exists.', true); draft = freshDraft(); go('invoices'); return; }
    if (isCounted(cur)) { moveStock(cur.lines, +1); moveStock(lines, -1); }   // put the old lines back, take the new ones
    const keepDay = !c.date || dayOf(cur.createdAt) === c.date;
    putDoc('invoices', { ...cur, client, lines, ...t, createdAt: keepDay ? cur.createdAt : dayIso(c.date) });
    draft = freshDraft();
    viewId = cur.id;
    toast('Bill ' + cur.billNo + ' updated.');
    go('invoice-view');
    return;
  }
  const inv = {
    id: uid(), billNo: nextBillNo(), createdAt: dayIso(c.date), client, lines, ...t,
    sentOn: null, orderId: null, waStatus: 'awaiting', source: 'manual'
  };
  putDoc('invoices', inv);
  draft = freshDraft();
  viewId = inv.id;
  toast('Bill ' + inv.billNo + ' saved. Send it on WhatsApp, then press Mark Confirmed when the payment arrives.');
  go('invoice-view');
}

/* ---------- Multi-Client Orders (one item, many clients) ---------- */
let bulk = freshBulk();
function freshBulk() { return { itemId: '', rate: 0, rows: [{ name: '', phone: '', address: '', qty: 1 }], search: '' }; }
function batches() {
  const map = {};
  S.invoices.filter(i => i.bulkId).forEach(i => {
    const b = map[i.bulkId] || (map[i.bulkId] = { id: i.bulkId, item: i.lines[0]?.name || '', date: i.createdAt, qty: 0, total: 0, invs: [] });
    b.qty += Number(i.lines[0]?.qty) || 0; b.total += Number(i.total) || 0; b.invs.push(i);
  });
  return Object.values(map).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
function renderBulkList() {
  const list = batches();
  $('#page-bulk-orders').innerHTML = `
    <div class="toolbar"><button class="btn gold" data-new-bulk>+ New multi-client order</button></div>
    <p class="muted">Sell one item to many clients at once. One bill is made for each client, and the stock is taken right away.</p>
    ${list.length ? `<div class="panel" style="overflow-x:auto"><table>
      <thead><tr><th>Item</th><th>Date</th><th class="num">Clients</th><th class="num">Qty</th><th class="num">Total</th><th></th></tr></thead>
      <tbody>${list.map(b => `<tr>
        <td>${esc(b.item)}</td><td>${karachiDate(b.date)}</td><td class="num">${b.invs.length}</td><td class="num">${b.qty}</td><td class="num">${fmt(b.total)}</td>
        <td style="white-space:nowrap"><button class="btn sm" data-bulk-view="${esc(b.id)}">View</button>
        <button class="btn sm danger" data-bulk-del="${esc(b.id)}">Delete</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="panel"><p class="muted">No multi-client orders yet.</p></div>'}`;
}
function renderBulkInvoice() {
  const it = findItem(bulk.itemId);
  const qty = bulk.rows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  $('#page-bulk-invoice').innerHTML = `
    <div class="toolbar"><button class="btn" data-go="bulk-orders">← Back</button></div>
    <div class="panel"><h2>Item and price</h2>
      <div class="form-grid">
        <label class="full">Item
          <div class="combo">
            <input id="bulkSearch" value="${esc(bulk.search || it?.name || '')}" placeholder="Type item name…" autocomplete="off">
            <div class="combo-list" id="bulkList" ${bulk.search.trim() ? '' : 'hidden'}></div>
          </div>
        </label>
        <label>Price per piece (Rs.)<input type="number" id="bulkRate" min="0" step="0.01" value="${bulk.rate}"></label>
      </div>
    </div>
    <div class="panel"><h2>Clients</h2>
      <div style="overflow-x:auto"><table>
        <thead><tr><th>Name</th><th>Phone</th><th>Address</th><th class="num">Qty</th><th></th></tr></thead>
        <tbody>${bulk.rows.map((r, i) => `<tr>
          <td><input data-brow="${i}" data-f="name" value="${esc(r.name)}"></td>
          <td><input data-brow="${i}" data-f="phone" value="${esc(r.phone)}"></td>
          <td><input data-brow="${i}" data-f="address" value="${esc(r.address)}"></td>
          <td class="num"><input type="number" min="1" data-brow="${i}" data-f="qty" value="${r.qty}" style="width:80px"></td>
          <td><button class="btn-link danger" data-brow-del="${i}">✕</button></td></tr>`).join('')}
        </tbody></table></div>
      <div class="btn-row"><button class="btn sm" id="bulkAddRow">+ Add client</button></div>
      <div class="totals"><span>Total qty <b id="bulkQty">${qty}</b>${it ? ` of stock ${it.stock ?? 0}` : ''}</span>
        <span class="grand" id="bulkAmt">${fmt(round2(qty * bulk.rate))}</span></div>
      <div class="btn-row">
        <button class="btn" id="bulkCancel">Cancel</button>
        <button class="btn gold" id="bulkSave">Create ${bulk.rows.length} bill${bulk.rows.length === 1 ? '' : 's'}</button>
      </div>
    </div>`;
  drawBulkHits();
}
function drawBulkHits() {
  const el = $('#bulkList');
  if (!el) return;
  const term = optKey(bulk.search);
  const hits = term ? S.items.filter(x => optKey(x.name).includes(term)).slice(0, 8) : [];
  el.innerHTML = hits.map(x => `<button type="button" class="combo-opt" data-bulk-pick="${esc(x.id)}"><span>${esc(x.name)}</span><small>${fmt(x.basePrice)} · stock ${x.stock ?? 0}</small></button>`).join('')
    || (term ? '<div class="combo-empty">No item found.</div>' : '');
  el.hidden = !term;
}
$('#page-bulk-invoice').addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'bulkSearch') { bulk.search = t.value; drawBulkHits(); return; }
  if (t.id === 'bulkRate') { bulk.rate = Math.max(0, Number(t.value) || 0); updateBulkTotals(); return; }
  if (t.dataset.brow !== undefined) {
    const r = bulk.rows[+t.dataset.brow];
    if (!r) return;
    r[t.dataset.f] = t.dataset.f === 'qty' ? Math.max(0, parseInt(t.value, 10) || 0) : t.value;
    if (t.dataset.f === 'qty') updateBulkTotals();
  }
});
function updateBulkTotals() {
  const qty = bulk.rows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const q = $('#bulkQty'), a = $('#bulkAmt');
  if (q) q.textContent = qty;
  if (a) a.textContent = fmt(round2(qty * bulk.rate));
}
$('#page-bulk-invoice').addEventListener('mousedown', (e) => {
  const pick = e.target.closest('[data-bulk-pick]');
  if (!pick) return;
  e.preventDefault();
  const it = findItem(pick.dataset.bulkPick);
  if (!it) return;
  bulk.itemId = it.id; bulk.rate = round2(Number(it.basePrice) || 0); bulk.search = '';
  renderBulkInvoice();
});
$('#page-bulk-invoice').addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('#bulkAddRow')) { bulk.rows.push({ name: '', phone: '', address: '', qty: 1 }); renderBulkInvoice(); return; }
  const del = t.closest('[data-brow-del]');
  if (del) { bulk.rows.splice(+del.dataset.browDel, 1); if (!bulk.rows.length) bulk.rows.push({ name: '', phone: '', address: '', qty: 1 }); renderBulkInvoice(); return; }
  if (t.closest('#bulkCancel')) { bulk = freshBulk(); go('bulk-orders'); return; }
  if (t.closest('#bulkSave')) saveBulk();
});
function saveBulk() {
  const it = findItem(bulk.itemId);
  if (!it) { toast('Choose an item first.', true); return; }
  const rows = bulk.rows.filter(r => r.name.trim() && r.qty > 0);
  if (!rows.length) { toast('Add at least one client with a name and quantity.', true); return; }
  const need = rows.reduce((s, r) => s + r.qty, 0);
  if (need > (Number(it.stock) || 0)) { toast(`Only ${it.stock ?? 0} in stock. You need ${need}.`, true); return; }
  const rate = round2(Math.max(0, bulk.rate)), now = new Date().toISOString(), bulkId = uid();
  rows.forEach(r => {
    const amount = round2(r.qty * rate);
    putDoc('invoices', {
      id: uid(), billNo: nextBillNo(), createdAt: now,
      client: { name: r.name.trim(), phone: r.phone.trim(), address: r.address.trim() },
      lines: [{ itemId: it.id, name: it.name, variant: '', packPick: '', sizePick: '', colorPick: '', qty: r.qty, rate, amount }],
      delivery: 0, adjustments: 0, discount: 0, subtotal: amount, total: amount, sentOn: null, orderId: null,
      source: 'bulk', bulkId
    });
  });
  moveStock(rows.map(r => ({ itemId: it.id, qty: r.qty })), -1);
  bulk = freshBulk();
  toast(rows.length + ' bills created, stock updated.');
  go('bulk-orders');
}
function deleteBatch(id) {
  const b = batches().find(x => x.id === id);
  if (!b || !confirm('Delete this order and its ' + b.invs.length + ' bills? Stock will be put back.')) return;
  b.invs.forEach(inv => { moveStock(inv.lines, +1); removeDoc('invoices', inv.id); });
  toast('Order deleted, stock put back.');
}
function renderBulkView() {
  const b = batches().find(x => x.id === bulkViewId);
  $('#page-bulk-view').innerHTML = !b
    ? '<div class="panel"><p class="muted">This order was not found.</p><button class="btn" data-go="bulk-orders">Back</button></div>'
    : `<div class="toolbar"><button class="btn" data-go="bulk-orders">← Back</button></div>
       <div class="panel"><h2>${esc(b.item)}</h2>
       <p class="muted">${karachiDate(b.date)} · ${b.invs.length} clients · ${b.qty} pcs · ${fmt(b.total)}</p>
       ${invoiceTable(b.invs.slice().sort(byNewest), false)}</div>`;
}

/* ---------- Clients ---------- */
function renderClients() {
  const map = {};
  S.invoices.filter(isCounted).forEach(inv => {
    const key = clientKey(inv);
    const c = map[key] || (map[key] = { key, name: inv.client?.name || '', phone: inv.client?.phone || '', total: 0, count: 0, last: inv.createdAt });
    c.total += Number(inv.total) || 0; c.count++;
    if (String(inv.createdAt) > String(c.last)) c.last = inv.createdAt;
  });
  const clients = Object.values(map).sort((a, b) => b.total - a.total);
  $('#page-clients').innerHTML = `
    <div class="toolbar"><input id="clientSearch" type="search" placeholder="Search clients" aria-label="Search clients"></div>
    <p class="muted">Everyone billed, ranked by spend. Click a client to see their bills.</p>
    ${clients.length ? `<div class="panel" style="overflow-x:auto"><table>
      <thead><tr><th>Client</th><th>Phone</th><th class="num">Bills</th><th class="num">Total spent</th><th>Last bill</th></tr></thead>
      <tbody id="clientBody">${clients.map(c => `<tr data-q="${esc((c.name + ' ' + c.phone).toLowerCase())}" data-client-row="${esc(c.key)}" data-name="${esc(c.name)}" class="click-row">
        <td>${esc(c.name)}</td><td class="mono">${esc(c.phone || '—')}</td><td class="num">${c.count}</td><td class="num">${fmt(c.total)}</td><td>${karachiDate(c.last)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="panel"><p class="muted">No clients yet. Clients appear after their first bill.</p></div>'}`;
}
$('#page-clients').addEventListener('input', (e) => {
  if (e.target.id !== 'clientSearch') return;
  const q = e.target.value.trim().toLowerCase();
  document.querySelectorAll('#clientBody tr').forEach(r => { r.style.display = r.dataset.q.includes(q) ? '' : 'none'; });
});

/* ---------- Monthly earnings (confirmed bills only) ---------- */
function monthLabel(key) { return new Date(key + '-15T12:00:00+05:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Karachi' }); }
function prevMonthKey(key) { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 2, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
function trendPill(pct) {
  if (pct === null) return '<span class="muted">—</span>';
  const up = pct >= 0;
  return `<span class="pill ${up ? 'sent' : 'low'}">${up ? '▲' : '▼'} ${Math.abs(pct).toFixed(1)}%</span>`;
}
function renderEarnings() {
  const counted = S.invoices.filter(isCounted);
  const byKey = {};
  counted.forEach(inv => {
    const key = dayOf(inv.createdAt).slice(0, 7);
    const m = byKey[key] || (byKey[key] = { key, total: 0, count: 0 });
    m.total += Number(inv.total) || 0; m.count += 1;
  });
  const months = Object.values(byKey).sort((a, b) => b.key.localeCompare(a.key));
  const thisKey = dayOf(new Date().toISOString()).slice(0, 7);
  const pctFor = key => { const cur = byKey[key], prev = byKey[prevMonthKey(key)]; return cur && prev && prev.total ? (cur.total - prev.total) / prev.total * 100 : null; };
  const best = months.reduce((b, m) => (!b || m.total > b.total ? m : b), null);
  const avg = months.length ? months.reduce((s, m) => s + m.total, 0) / months.length : 0;
  const max = Math.max(1, ...months.map(m => m.total));
  const inRange = inv => { const d = dayOf(inv.createdAt); return (!earnFrom || d >= earnFrom) && (!earnTo || d <= earnTo); };
  const hits = (earnFrom || earnTo) ? counted.filter(inRange) : [];
  const thisM = byKey[thisKey];
  $('#page-earnings').innerHTML = `
    <div class="cards">
      <div class="stat">This month<b>${fmt(thisM ? thisM.total : 0)}</b></div>
      <div class="stat">Change vs last month<b>${trendPill(pctFor(thisKey))}</b></div>
      <div class="stat">Best month<b>${best ? esc(monthLabel(best.key)) : '—'}</b></div>
      <div class="stat">Average / month<b>${fmt(Math.round(avg))}</b></div>
    </div>
    <div class="panel"><h2>Pick your own dates</h2>
      <p class="muted">Choose a start date and an end date to see how much was earned in that period.</p>
      <div class="form-grid">
        <label>From<input type="date" id="earnFrom" value="${esc(earnFrom)}"></label>
        <label>To<input type="date" id="earnTo" value="${esc(earnTo)}"></label>
      </div>
      ${(earnFrom || earnTo) ? `<div class="totals"><span>Bills in range: <b>${hits.length}</b></span><span class="grand">Total ${fmt(round2(hits.reduce((s, i) => s + (Number(i.total) || 0), 0)))}</span></div>` : ''}
    </div>
    <div class="panel"><h2>Month by month</h2>
      <p class="muted">Click a month to see its bills.</p>
      ${months.length ? months.map(m => `
        <div class="earn-row" data-month-row="${m.key}">
          <div class="earn-month">${esc(monthLabel(m.key))}</div>
          <div class="earn-track"><div class="earn-fill" style="width:${(m.total / max * 100).toFixed(1)}%"></div></div>
          <div class="earn-total">${fmt(m.total)}</div>
          <div class="earn-meta">${trendPill(pctFor(m.key))} <span class="muted">${m.count} bill${m.count === 1 ? '' : 's'}</span></div>
        </div>`).join('') : '<p class="muted">No confirmed bills yet.</p>'}
    </div>`;
}
$('#page-earnings').addEventListener('change', (e) => {
  if (e.target.id === 'earnFrom') { earnFrom = e.target.value; renderEarnings(); }
  if (e.target.id === 'earnTo') { earnTo = e.target.value; renderEarnings(); }
});

/* ---------- Clicks that work anywhere (links, rows, buttons on many pages) ---------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest ? e.target : null;
  if (!el) return;
  const goEl = el.closest('[data-go]');
  if (goEl) {
    if (goEl.dataset.go === 'invoices') showHistory(null);
    else go(goEl.dataset.go);
    return;
  }
  const t = el.closest('[data-new-bill]');
  if (t) { draft = freshDraft(); go('invoice-new'); return; }
  if (el.closest('[data-clear-filter]')) { histFilter = null; renderInvoices(); return; }
  const vb = el.closest('[data-view-bill]');
  if (vb) { viewId = vb.dataset.viewBill; go('invoice-view'); return; }
  const eb = el.closest('[data-edit-bill]');
  if (eb) { openBillEdit(eb.dataset.editBill); return; }
  const db_ = el.closest('[data-del-bill]');
  if (db_) { viewId = db_.dataset.delBill; deleteBill(viewId); return; }
  if (el.closest('[data-new-bulk]')) { bulk = freshBulk(); go('bulk-invoice'); return; }
  const bv = el.closest('[data-bulk-view]');
  if (bv) { bulkViewId = bv.dataset.bulkView; go('bulk-view'); return; }
  const bd = el.closest('[data-bulk-del]');
  if (bd) { deleteBatch(bd.dataset.bulkDel); return; }
  const cr = el.closest('[data-client-row]');
  if (cr) { showHistory({ client: cr.dataset.clientRow, name: cr.dataset.name }); return; }
  const mr = el.closest('[data-month-row]');
  if (mr) { showHistory({ month: mr.dataset.monthRow }); return; }
  const ei = el.closest('[data-edit-item]');
  if (ei) { openItemModal(ei.dataset.editItem); return; }
});

/* ---------- Bank details ---------- */
function renderBank() {
  const acc = S.bank.accounts || [];
  const edit = acc.find(a => a.id === editBankId) || {};
  const fields = [
    ['label', 'Label (e.g. HBL Current)', true],
    ['title', 'Account title', true],
    ['bankName', 'Bank name', true],
    ['accountNo', 'Account number', true],
    ['iban', 'IBAN', true],
    ['branch', 'Branch (optional)', false],
    ['wallet', 'Mobile wallet number, JazzCash or Easypaisa (optional)', false]
  ];
  $('#page-bank').innerHTML = `
    <div class="panel"><h2>Saved accounts</h2>
      ${acc.length ? `<div style="overflow-x:auto"><table>
        <thead><tr><th>Label</th><th>Account title</th><th>Bank</th><th>Account no</th><th>IBAN</th><th></th></tr></thead>
        <tbody>${acc.map(a => `<tr>
          <td>${esc(a.label)} ${S.bank.defaultId === a.id ? '<span class="pill">Default</span>' : ''}</td>
          <td>${esc(a.title)}</td><td>${esc(a.bankName)}</td>
          <td class="mono">${esc(a.accountNo)}</td><td class="mono">${esc(a.iban)}</td>
          <td style="white-space:nowrap">
            <button class="btn sm" data-bank-act="copy" data-id="${esc(a.id)}">Copy</button>
            <button class="btn sm" data-bank-act="edit" data-id="${esc(a.id)}">Edit</button>
            ${S.bank.defaultId === a.id ? '' : `<button class="btn sm" data-bank-act="default" data-id="${esc(a.id)}">Default</button>`}
            <button class="btn sm danger" data-bank-act="delete" data-id="${esc(a.id)}">Delete</button>
          </td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted">No bank accounts yet. Add one below. Bills need a bank account to show payment details.</p>'}
    </div>
    <div class="panel"><h2>${edit.id ? 'Edit account' : 'Add account'}</h2>
      <form id="bankForm" class="form-grid">
        ${fields.map(([k, p, req]) => `<label class="${k === 'label' || k === 'wallet' ? '' : ''}">${esc(p)}<input name="${k}" value="${esc(edit[k] || '')}" ${req ? 'required' : ''}></label>`).join('')}
        <div class="full" style="display:flex;gap:8px">
          <button class="btn primary" type="submit">${edit.id ? 'Save changes' : 'Add account'}</button>
          ${edit.id ? '<button class="btn" type="button" id="bankCancel">Cancel</button>' : ''}
        </div>
      </form>
    </div>`;
}
$('#page-bank').addEventListener('submit', (e) => {
  if (e.target.id !== 'bankForm') return;
  e.preventDefault();
  const f = e.target;
  const data = {};
  ['label', 'title', 'bankName', 'accountNo', 'iban', 'branch', 'wallet'].forEach(k => { data[k] = f[k].value.trim(); });
  if (!data.label || !data.title || !data.bankName || !data.accountNo || !data.iban) { toast('Fill in the required bank fields', true); return; }
  const accounts = S.bank.accounts || [];
  if (editBankId) {
    S.bank.accounts = accounts.map(a => a.id === editBankId ? { ...a, ...data } : a);
    editBankId = '';
  } else {
    const acc = { id: uid(), ...data };
    S.bank.accounts = [...accounts, acc];
    if (!S.bank.defaultId) S.bank.defaultId = acc.id;
  }
  saveBank();
  toast('Bank details saved');
  renderBank();
});
$('#page-bank').addEventListener('click', (e) => {
  if (e.target.id === 'bankCancel') { editBankId = ''; renderBank(); return; }
  const b = e.target.closest('[data-bank-act]');
  if (!b) return;
  const id = b.dataset.id;
  const acc = S.bank.accounts.find(a => a.id === id);
  if (!acc) return;
  switch (b.dataset.bankAct) {
    case 'copy': {
      const block = `Account title: ${acc.title}\nBank: ${acc.bankName}\nAccount no: ${acc.accountNo}\nIBAN: ${acc.iban}`;
      navigator.clipboard?.writeText(block).then(() => toast('Bank details copied'), () => toast('Could not copy', true));
      break;
    }
    case 'edit': editBankId = id; renderBank(); break;
    case 'default': S.bank.defaultId = id; saveBank(); renderBank(); break;
    case 'delete':
      if (!confirm(`Delete ${acc.label}?`)) return;
      S.bank.accounts = S.bank.accounts.filter(a => a.id !== id);
      if (S.bank.defaultId === id) S.bank.defaultId = S.bank.accounts[0]?.id || '';
      saveBank();
      renderBank();
      break;
  }
});

/* ---------- Send bill to client on WhatsApp ---------- */
// 03XX-XXXXXXX, +923XX..., 923XX... -> 923XXXXXXXXX (12 digits, no +)
function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = '92' + d.slice(1);
  else if (d.length === 10 && d.startsWith('3')) d = '92' + d;
  return d.length === 12 && d.startsWith('92') ? d : null;
}

function loadJsPdf() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  jsPdfPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = JSPDF_URL;
    s.onload = () => resolve(window.jspdf.jsPDF);
    s.onerror = () => reject(new Error('Could not load the PDF library. Check the internet connection.'));
    document.head.appendChild(s);
  });
  return jsPdfPromise;
}
// The bill PDF uses the shared layout in bill-pdf.js (same design as the bill page)
function fileToDataUrl(url) {
  return fetch(url).then(r => r.blob()).then(b => new Promise((ok, no) => {
    const fr = new FileReader();
    fr.onload = () => ok(fr.result);
    fr.onerror = no;
    fr.readAsDataURL(b);
  }));
}
function prettyDate(iso) { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' }); }
function thumbFor(it, variant) {
  if (!it) return null;
  const parts = String(variant || '').split(' · ');
  const pic = (it.colorOptions || []).find(c => c.thumb && parts.includes(c.label));
  const src = pic ? pic.thumb : it.thumb;
  return /^data:image\/(jpeg|png);/.test(src || '') ? src : null;
}
async function billPdf(inv) {
  const JsPDF = await loadJsPdf();
  const logo = await fileToDataUrl('logo-mark.png').catch(() => null);
  const bill = {
    no: 'JSK-' + inv.billNo,
    date: prettyDate(inv.createdAt),
    client: { name: inv.client?.name || '', address: inv.client?.address || '' },
    lines: inv.lines.map(l => {
      const it = findItem(l.itemId);
      return { name: l.name, variant: l.variant || '', qty: l.qty, unit: it?.unit === 'len' ? 'm' : 'pc', rate: l.rate, amount: l.amount, thumb: thumbFor(it, l.variant) };
    }),
    subtotal: inv.subtotal, delivery: inv.delivery, discount: inv.discount, total: inv.total
  };
  return window.jskBillPdf(JsPDF, bill, logo);
}
function markSent(inv) {
  const cur = S.invoices.find(i => i.id === inv.id) || inv;
  putDoc('invoices', { ...cur, sentOn: new Date().toISOString() });
}

/* ---------- Categories ---------- */
function catList() {
  return S.store.categories?.length ? S.store.categories : DEFAULT_CATS.map(name => ({ name }));
}
function groupOptions(current) {
  const names = catList().map(c => c.name);
  if (current && !names.includes(current)) names.push(current);
  return names.map(n => `<option ${current === n ? 'selected' : ''}>${esc(n)}</option>`).join('');
}
function saveStore() {
  S.store.categories = catList().map(c => ({ ...c }));
  try { localStorage.setItem(KEY.store, JSON.stringify(S.store)); }
  catch (err) { toast('Could not save on this device: ' + err.message, true); }
  if (db) fsLib.setDoc(fsLib.doc(db, 'settings', 'store'), clean(S.store)).catch(err => toast('Sync failed: ' + err.message, true));
  renderLive();
}
function renderCategories() {
  const cats = catList();
  const rows = cats.map((c, i) => {
    const count = S.items.filter(it => it.group === c.name).length;
    return `<tr>
      <td><input value="${esc(c.name)}" data-cat-rename="${i}" aria-label="Category name"></td>
      <td><input value="${esc((c.subs || []).join(', '))}" data-cat-subs="${i}" placeholder="e.g. Golden Ball, Moti (Pearls)" aria-label="Sub-categories" style="min-width:240px"></td>
      <td>${c.photo ? `<img class="cat-thumb-admin" src="${c.photo}" alt="">` : '<span class="muted">No photo</span>'}
        <input type="file" accept="image/*" data-cat-photo="${i}" style="max-width:220px">
        ${c.photo ? `<button class="btn sm" data-cat-photo-del="${i}">Remove photo</button>` : ''}</td>
      <td class="num">${count}</td>
      <td><input type="checkbox" data-cat-feature="${i}" ${c.feature ? 'checked' : ''} aria-label="Show as banner"></td>
      <td class="right" style="white-space:nowrap">
        <button class="btn sm" data-cat-move="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
        <button class="btn sm" data-cat-move="${i}" data-dir="1" ${i === cats.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
        <button class="btn sm danger" data-cat-del="${i}">Delete</button>
      </td></tr>`;
  }).join('');
  $('#page-categories').innerHTML = `
    <div class="panel">
      <h2>Categories</h2>
      <p class="muted">These names appear in the shop menu, the shop filter and the item form, in the order shown here. Renaming a category moves its products with it. A category must be empty before it can be deleted.</p>
      <form id="catAddForm" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
        <input name="name" placeholder="New category name" required maxlength="60" style="max-width:320px">
        <button class="btn primary" type="submit">Add category</button>
        <span class="form-error" id="catErr"></span>
      </form>
      <table><thead><tr><th>Name</th><th>Sub-categories (comma separated)</th><th>Photo</th><th class="num">Products</th><th>Banner</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" class="muted">No categories yet.</td></tr>'}</tbody></table>
    </div>`;
}
$('#page-categories').addEventListener('submit', (e) => {
  if (e.target.id !== 'catAddForm') return;
  e.preventDefault();
  const name = e.target.name.value.trim();
  const err = $('#catErr');
  err.textContent = '';
  if (!name) return;
  if (catList().some(c => c.name.toLowerCase() === name.toLowerCase())) { err.textContent = 'That category already exists.'; return; }
  S.store.categories = [...catList(), { name }];
  saveStore();
  e.target.reset();
  toast('Category added');
});
$('#page-categories').addEventListener('change', (e) => {
  if (e.target.dataset.catSubs !== undefined) {
    const idx = Number(e.target.dataset.catSubs);
    const cats = catList();
    cats[idx] = { ...cats[idx], subs: e.target.value.split(',').map(x => x.trim()).filter(Boolean) };
    S.store.categories = cats;
    saveStore();
    toast('Sub-categories saved');
    return;
  }
  if (e.target.dataset.catFeature !== undefined) {
    const idx = Number(e.target.dataset.catFeature);
    const cats = catList();
    const chosen = cats.filter((c, j) => j !== idx && c.feature).length;
    if (e.target.checked && chosen >= 2) {
      e.target.checked = false;
      toast('Only two categories can be shown as banners. Untick one first.', true);
      return;
    }
    cats[idx] = { ...cats[idx], feature: e.target.checked };
    S.store.categories = cats;
    saveStore();
    return;
  }
  if (e.target.dataset.catPhoto !== undefined) {
    const idx = Number(e.target.dataset.catPhoto);
    const file = e.target.files[0];
    if (!file) return;
    compress(file, 480, 0.8).then(dataUrl => {
      const cats = catList();
      cats[idx] = { ...cats[idx], photo: dataUrl };
      S.store.categories = cats;
      saveStore();
      toast('Photo saved');
    }).catch(err => toast(err.message, true));
    return;
  }
  const i = e.target.dataset.catRename;
  if (i === undefined) return;
  const cats = catList();
  const oldName = cats[i].name;
  const newName = e.target.value.trim();
  if (!newName || newName === oldName) { e.target.value = oldName; return; }
  if (cats.some((c, j) => j !== Number(i) && c.name.toLowerCase() === newName.toLowerCase())) {
    toast('That category already exists.', true); e.target.value = oldName; return;
  }
  const affected = S.items.filter(it => it.group === oldName);
  affected.forEach(it => putDoc('items', { ...it, group: newName }));
  cats[i] = { ...cats[i], name: newName };
  S.store.categories = cats;
  saveStore();
  toast(`Renamed to ${newName}${affected.length ? ` (${affected.length} products moved)` : ''}`);
});
$('#page-categories').addEventListener('click', (e) => {
  const mv = e.target.closest('[data-cat-move]');
  const del = e.target.closest('[data-cat-del]');
  const pdel = e.target.closest('[data-cat-photo-del]');
  const cats = catList();
  if (pdel) {
    const idx = Number(pdel.dataset.catPhotoDel);
    const { photo, ...rest } = cats[idx];
    cats[idx] = rest;
    S.store.categories = cats;
    saveStore();
    toast('Photo removed');
    return;
  }
  if (mv) {
    const i = Number(mv.dataset.catMove), j = i + Number(mv.dataset.dir);
    if (j < 0 || j >= cats.length) return;
    [cats[i], cats[j]] = [cats[j], cats[i]];
    S.store.categories = cats;
    saveStore();
    return;
  }
  if (del) {
    const i = Number(del.dataset.catDel);
    const count = S.items.filter(it => it.group === cats[i].name).length;
    if (count) { toast(`Move or rename the ${count} product(s) in this category first.`, true); return; }
    if (!confirm(`Delete the category "${cats[i].name}"?`)) return;
    cats.splice(i, 1);
    S.store.categories = cats;
    saveStore();
    toast('Category deleted');
  }
});

/* ---------- Settings / data ---------- */
function renderData() {
  $('#page-data').innerHTML = `
    <div class="panel">
      <h2>Import old backup</h2>
      <p class="muted">Choose the JSON backup from the old warehouse. Items go under "Indian Material" (you can rename it later in Categories), and all old invoices come in with their bill numbers and dates. Items not on the website come in hidden. Stock is not changed by the invoices, since the backup stock already reflects them.</p>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <input type="file" id="importFile" accept=".json,application/json" style="max-width:320px">
        <button class="btn primary" id="importBtn" type="button">Import items and invoices</button>
        <span class="muted" id="importMsg"></span>
      </div>
    </div>
    <div class="panel"><h2>Pre-booking</h2>
      <p class="muted">When pre-booking is off, the pre-booking section, its menu link and the pre-booking filter are hidden on the storefront. Items keep their own pre-book setting, so turning it back on restores them.</p>
      <label class="check"><input type="checkbox" id="prebookToggle" ${S.store.prebooking ? 'checked' : ''}> <strong>Pre-booking is ${S.store.prebooking ? 'ON' : 'OFF'}</strong></label>
    </div>
    <div class="panel"><h2>Change password</h2>
      <form id="passForm" class="form-grid">
        <label>New password<input type="password" name="p1" minlength="6" required></label>
        <label>Confirm<input type="password" name="p2" minlength="6" required></label>
        <div class="full" style="display:flex;gap:10px;align-items:center">
          <button class="btn primary" type="submit">Update password</button>
          <span class="form-error" id="passErr"></span>
        </div>
      </form>
    </div>
    <div class="panel"><h2>Export</h2>
      <p class="muted">Download a spreadsheet (CSV) or a full backup of everything in this app.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" data-export="invoices">Invoices (CSV)</button>
        <button class="btn" data-export="items">Inventory (CSV)</button>
        <button class="btn" data-export="backup">Full backup (JSON)</button>
      </div>
    </div>
    <div class="panel"><h2>Erase warehouse data</h2>
      <p class="muted">Deletes every item, order and bill, here and in the cloud. Categories, bank accounts and the pre-booking setting are kept. This cannot be undone.</p>
      <div class="form-grid">
        <label class="full">Type DELETE to confirm<input id="eraseText" autocomplete="off"></label>
      </div>
      <div class="btn-row"><button class="btn danger" id="eraseBtn" disabled>Erase items, orders and bills</button></div>
      <div class="form-error" id="eraseErr"></div>
    </div>`;
}
async function eraseEverything() {
  if (db) {
    for (const col of ['items', 'orders', 'invoices']) {
      const snap = await fsLib.getDocs(fsLib.collection(db, col));
      const docs = snap.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const batch = fsLib.writeBatch(db);
        docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    }
  }
  S.items = []; S.orders = []; S.invoices = [];
  ['items', 'orders', 'invoices'].forEach(col => persist(col));
  draft = freshDraft();
  toast('Erased. You can start fresh.');
  renderLive();
}
$('#page-data').addEventListener('input', (e) => {
  if (e.target.id === 'eraseText') $('#eraseBtn').disabled = e.target.value.trim() !== 'DELETE';
});
$('#page-data').addEventListener('click', async (e) => {
  if (e.target.id !== 'eraseBtn') return;
  const btn = e.target;
  btn.disabled = true; btn.textContent = 'Erasing…';
  try { await eraseEverything(); }
  catch (ex) { $('#eraseErr').textContent = 'Could not erase: ' + ex.message; btn.disabled = false; }
  finally { btn.textContent = 'Erase items, orders and bills'; }
});
$('#page-data').addEventListener('submit', async (e) => {
  if (e.target.id !== 'passForm') return;
  e.preventDefault();
  const f = e.target;
  const err = $('#passErr');
  err.textContent = '';
  if (f.p1.value !== f.p2.value) { err.textContent = 'Passwords do not match.'; return; }
  if (f.p1.value.length < 6) { err.textContent = 'Use at least 6 characters.'; return; }
  localStorage.setItem(KEY.pass, await sha256(f.p1.value));
  f.reset();
  toast('Password updated');
});
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvCell = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
const toCsv = rows => rows.map(r => r.map(csvCell).join(',')).join('\n');
$('#page-data').addEventListener('click', (e) => {
  const b = e.target.closest('[data-export]');
  if (!b) return;
  const stamp = karachiDate(new Date().toISOString());
  if (b.dataset.export === 'invoices') {
    const rows = [['Bill', 'Date', 'Client', 'Phone', 'Subtotal', 'Delivery', 'Adjustments', 'Discount', 'Total', 'Sent']];
    S.invoices.slice().sort(byNewest).forEach(i => rows.push([i.billNo, karachiDate(i.createdAt), i.client?.name, i.client?.phone, i.subtotal, i.delivery, i.adjustments, i.discount, i.total, i.sentOn ? karachiDateTime(i.sentOn) : '']));
    download(`jsk-invoices-${stamp}.csv`, toCsv(rows), 'text/csv');
  } else if (b.dataset.export === 'items') {
    const rows = [['Name', 'Group', 'Sub-item', 'Base price', 'Stock', 'Tag', 'Pre-book']];
    S.items.forEach(i => rows.push([i.name, i.group, i.sub, i.basePrice, i.stock, i.tag, i.preorder ? 'yes' : 'no']));
    download(`jsk-inventory-${stamp}.csv`, toCsv(rows), 'text/csv');
  } else {
    download(`jsk-backup-${stamp}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), items: S.items, orders: S.orders, invoices: S.invoices, bank: S.bank }, null, 2), 'application/json');
  }
});

$('#page-data').addEventListener('change', (e) => {
  if (e.target.id !== 'prebookToggle') return;
  S.store.prebooking = e.target.checked;
  saveStore();
  toast(e.target.checked ? 'Pre-booking is on' : 'Pre-booking is off');
});

/* ---------- Global wiring ---------- */
$('#modalClose').addEventListener('click', closeModal);
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

/* ---------- Add New Item (always-visible form on the Inventory page) ---------- */
let newPhotos = [];
const MAX_NEW_PHOTOS = 4;
function fillNewSub(keep) {
  const f = $('#addItemForm');
  const list = [...subsFor(f.group.value)];
  if (keep && !list.includes(keep)) list.push(keep);
  f.sub.innerHTML = '<option value="">None</option>' + list.map(x => `<option ${x === keep ? 'selected' : ''}>${esc(x)}</option>`).join('');
}
function refreshNewFormGroups() {
  const f = $('#addItemForm');
  if (!f) return;
  const cur = f.group.value;
  f.group.innerHTML = groupOptions(cur || catList()[0]?.name);
  fillNewSub(f.sub.value);
}
function drawNewPhotos() {
  $('#niPreview').innerHTML = newPhotos.map((x, i) => `
    <div class="add-pic">
      <img src="${x.thumb || x.photo}" alt="Photo ${i + 1}">
      ${i === 0 ? '<span class="photo-badge">Main</span>' : ''}
      <button type="button" data-new-rm="${i}" aria-label="Remove photo ${i + 1}">✕</button>
    </div>`).join('');
}
(function wireAddForm() {
  const f = $('#addItemForm');
  if (!f) return;
  refreshNewFormGroups();
  f.group.addEventListener('change', () => fillNewSub(''));
  $('#niPreview').addEventListener('click', (e) => {
    const b = e.target.closest('[data-new-rm]');
    if (!b) return;
    newPhotos.splice(+b.dataset.newRm, 1);
    drawNewPhotos();
  });
  $('#niPhotos').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    const room = MAX_NEW_PHOTOS - newPhotos.length;
    $('#niPhotoErr').textContent = files.length > room ? `Only ${Math.max(0, room)} more photo${room === 1 ? '' : 's'} fit (max ${MAX_NEW_PHOTOS}).` : '';
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        const photo = await compress(file, 1000, 0.75);
        const thumb = await compress(file, 300, 0.8);
        newPhotos.push({ photo, thumb });
        drawNewPhotos();
      } catch (ex) { $('#niPhotoErr').textContent = ex.message; }
    }
  });
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const err = $('#niErr');
    err.textContent = '';
    const name = f.name.value.trim();
    const basePrice = Number(f.basePrice.value);
    if (!name) { err.textContent = 'Enter the item name.'; return; }
    if (!(basePrice > 0)) { err.textContent = 'Enter a base price above zero.'; return; }
    const onSale = f.onSale.checked;
    const sale = Math.round(Number(f.salePct.value) || 0);
    if (onSale && !(sale >= 1 && sale <= 89)) { err.textContent = 'Enter the sale discount, from 1 to 89.'; return; }
    const item = {
      id: uid(),
      name,
      group: f.group.value,
      sub: f.sub.value,
      basePrice: round2(basePrice),
      stock: Math.max(0, parseInt(f.stock.value, 10) || 0),
      unit: f.unit.value || null,
      art: 'flat',
      colors: ['#B8842E', '#E7C878'],
      tag: f.ownTag.value.trim() || (f.newTag.checked ? 'New' : ''),
      preorder: f.avail.value === 'pre',
      hidden: !f.showWeb.checked,
      featured: f.featured.checked,
      salePct: onSale ? sale : 0,
      desc: f.desc.value.trim(),
      ...readVariants(document.querySelector('#addItemForm .variant-box'))
    };
    const photoErr = applyPhotos(item, newPhotos);
    if (photoErr) { err.textContent = photoErr; return; }
    putDoc('items', item);
    f.reset();
    newPhotos = [];
    drawNewPhotos();
    resetVariants();
    refreshNewFormGroups();
    toast('Item added');
    go('inventory');
  });
})();

/* ---------- Variants (pack, size, colour; each with its own price and stock). Used by Add New Item and Edit Item ---------- */
const VAR_PH = { pack: 'Pack, e.g. 3 Pc', size: 'Size, e.g. Medium', color: 'Colour name, e.g. Green' };
const VAR_LABEL = { pack: 'Pack', size: 'Size', color: 'Colour' };
const VAR_TITLE = { pack: 'Pack options', size: 'Size options', color: 'Colour options' };
const VAR_HINT = { pack: 'e.g. 1 Pc, 3 Pc, 6 Pc', size: 'e.g. Small, Medium, 6mm', color: 'e.g. Green, Rani pink' };
const VAR_ADD = { pack: '+ Add pack', size: '+ Add size', color: '+ Add colour' };
function varRowHTML(kind, o = {}) {
  const pic = kind !== 'color' ? '' : `<button type="button" class="var-photo${o.thumb ? ' has-photo' : ''}" data-vphoto title="Choose a photo for this colour">
      ${o.thumb ? `<img src="${o.thumb}" alt="">` : '<span class="var-photo-empty">+<small>Choose</small></span>'}</button>`;
  const qty = kind === 'pack' ? '' : `<label class="var-field"><span>Pcs</span><input type="number" min="0" class="v-qty" value="${o.qty != null ? o.qty : ''}" placeholder="—" title="Pieces in stock (blank = not tracked)"></label>`;
  return `<div class="var-row" data-vrow="${kind}" ${o.thumb ? `data-thumb="${esc(o.thumb)}"` : ''}>
    ${pic}
    <label class="var-field var-name"><span>${VAR_LABEL[kind]}</span><input class="v-label" value="${esc(o.label || '')}" placeholder="${VAR_PH[kind]}"></label>
    <label class="var-field"><span>Price (PKR)</span><input type="number" min="0" class="v-price" value="${o.price > 0 ? o.price : ''}" placeholder="Item price"></label>
    ${qty}
    <button type="button" class="var-x" data-vrm aria-label="Remove option" title="Remove">✕</button>
  </div>`;
}
function variantBoxHTML(v = {}) {
  const lists = { pack: v.packOptions || [], size: v.sizeOptions || [], color: v.colorOptions || [] };
  const kinds = ['pack', 'size', 'color'];
  return `<div class="variant-box">
    <div class="var-head"><strong>Variants</strong> <span class="muted">Optional. Add only the ones this item needs. For a colour, choose its picture from the item photos.</span></div>
    <div class="var-choose">${kinds.map(k => `<button type="button" class="btn sm" data-vadd="${k}" ${lists[k].length ? 'hidden' : ''}>${VAR_ADD[k]}</button>`).join('')}</div>
    ${kinds.map(k => `<section class="var-panel" data-vblock="${k}" ${lists[k].length ? '' : 'hidden'}>
      <h4>${VAR_TITLE[k]}</h4><p class="muted">${VAR_HINT[k]}</p>
      <div class="var-rows">${lists[k].map(o => varRowHTML(k, o)).join('')}</div>
      <button type="button" class="var-add" data-vadd-row="${k}">${VAR_ADD[k]}</button>
    </section>`).join('')}
  </div>`;
}
function refreshVarBlocks(box) {
  box = box || document.querySelector('#addItemForm .variant-box');
  if (!box) return;
  ['pack', 'size', 'color'].forEach(k => {
    const block = box.querySelector(`[data-vblock="${k}"]`);
    const has = block.querySelectorAll('.var-row').length > 0;
    block.hidden = !has;
    box.querySelector(`[data-vadd="${k}"]`).hidden = has;
  });
}
function readVariants(box) {
  box = box || document.querySelector('#addItemForm .variant-box');
  const out = {};
  if (!box) return out;
  const read = (kind) => Array.from(box.querySelectorAll(`[data-vblock="${kind}"] .var-row`)).map(r => {
    const label = r.querySelector('.v-label').value.trim();
    if (!label) return null;
    const o = { label, price: Math.max(0, Number(r.querySelector('.v-price').value) || 0) };
    const q = r.querySelector('.v-qty');
    if (q && q.value.trim() !== '') o.qty = Math.max(0, Math.floor(Number(q.value) || 0));
    if (kind === 'color' && r.dataset.thumb) o.thumb = r.dataset.thumb;
    return o;
  }).filter(Boolean);
  const pack = read('pack'), size = read('size'), color = read('color');
  if (pack.length) out.packOptions = pack;
  if (size.length) out.sizeOptions = size;
  if (color.length) out.colorOptions = color;
  return out;
}
function resetVariants() {
  const box = document.querySelector('#addItemForm .variant-box');
  if (!box) return;
  box.querySelectorAll('.var-row').forEach(r => r.remove());
  box.querySelectorAll('.var-picker').forEach(p => p.remove());
  refreshVarBlocks(box);
}
// one delegated handler for every variant box (Add New Item and Edit Item)
document.addEventListener('click', (e) => {
  const t = e.target;
  const box = t.closest && t.closest('.variant-box');
  if (!box) return;
  const form = box.closest('form');
  const photos = form && form.id === 'itemForm' ? itemPhotos : newPhotos;
  const add = t.closest('[data-vadd]');
  if (add) {
    const k = add.dataset.vadd;
    box.querySelector(`[data-vblock="${k}"] .var-rows`).insertAdjacentHTML('beforeend', varRowHTML(k));
    refreshVarBlocks(box);
    return;
  }
  const addRow = t.closest('[data-vadd-row]');
  if (addRow) {
    const k = addRow.dataset.vaddRow;
    box.querySelector(`[data-vblock="${k}"] .var-rows`).insertAdjacentHTML('beforeend', varRowHTML(k));
    return;
  }
  const rm = t.closest('[data-vrm]');
  if (rm) {
    const row = rm.closest('.var-row');
    const next = row.nextElementSibling;
    if (next && next.classList.contains('var-picker')) next.remove();
    row.remove();
    refreshVarBlocks(box);
    return;
  }
  const photo = t.closest('[data-vphoto]');
  if (photo) {
    const row = photo.closest('.var-row');
    const open = row.nextElementSibling && row.nextElementSibling.classList.contains('var-picker');
    box.querySelectorAll('.var-picker').forEach(p => p.remove());
    if (open) return;
    if (!photos.length) { toast('Add the item photos first, then choose the colour photo.', true); return; }
    row.insertAdjacentHTML('afterend', `<div class="var-picker">${photos.map((x, i) => `<button type="button" data-vpick="${i}" aria-label="Use photo ${i + 1}"><img src="${x.thumb || x.photo}" alt=""></button>`).join('')}</div>`);
    return;
  }
  const pick = t.closest('[data-vpick]');
  if (pick) {
    const row = pick.closest('.var-picker').previousElementSibling;
    const thumb = photos[+pick.dataset.vpick].thumb;
    row.dataset.thumb = thumb;
    row.querySelector('[data-vphoto]').outerHTML = `<button type="button" class="var-photo has-photo" data-vphoto title="Choose a photo for this colour"><img src="${thumb}" alt=""></button>`;
    pick.closest('.var-picker').remove();
  }
});


/* ---------- Import the old warehouse backup (items) ---------- */
// Make a smaller JPEG copy of a photo (keeps the browser storage and the database record small)
function shrinkSrc(src, max, quality) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}
/* Turns the spreadsheet-style invoice file (sheets "Invoices" and "Invoice lines") into the old backup invoice shape. */
function sheetToInvoices(data) {
  const linesBy = {};
  for (const r of (Array.isArray(data['Invoice lines']) ? data['Invoice lines'] : [])) {
    const no = String(r['Invoice No'] || '');
    (linesBy[no] = linesBy[no] || []).push({
      itemId: null,
      name: r['Item'] || '',
      variant: r['Pack / colour / size'] || '',
      qty: Number(r['Qty']) || 0,
      price: Number(r['Unit price (PKR)']) || 0,
      amount: Number(r['Amount (PKR)']) || 0
    });
  }
  return (data['Invoices'] || []).filter(r => r && r['Invoice No']).map(r => {
    const no = String(r['Invoice No']);
    const disc = Number(r['Discount (PKR)']) || 0;
    return {
      id: no,
      invoiceNo: no,
      date: String(r['Date'] || '').slice(0, 10),
      clientName: r['Client'] || '',
      phone: r['Phone'] || '',
      address: r['Address'] || '',
      lines: linesBy[no] || [],
      deliveryCharges: Number(r['Delivery (PKR)']) || 0,
      adjustType: disc ? 'discount' : null,
      adjustAmount: disc,
      subtotal: Number(r['Subtotal (PKR)']) || 0,
      total: Number(r['Total (PKR)']) || 0
    };
  });
}
async function importBackup(file) {
  const msg = $('#importMsg');
  const CAT = 'Indian Material';
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { msg.textContent = 'That file could not be read. Choose the .json backup.'; return; }
  const sheet = !!data && !Array.isArray(data.items) && Array.isArray(data.Invoices);
  if (!data || (!Array.isArray(data.items) && !sheet)) { msg.textContent = 'This is not an old warehouse backup or an invoice file.'; return; }
  const oldItems = sheet ? [] : data.items;
  const oldInvoices = sheet ? sheetToInvoices(data) : (Array.isArray(data.invoices) ? data.invoices : []);
  if (!sheet && !catList().some(c => c.name === CAT)) {
    S.store.categories = [...catList(), { name: CAT }];
    saveStore();
  }
  let added = 0, hidden = 0, skipped = 0, failed = 0, firstErr = '';
  const list = oldItems.filter(o => o && o.name && Number(o.price) > 0);
  msg.textContent = `Importing ${list.length} items…`;
  for (const o of oldItems) {
    const price = Number(o.price);
    if (!o.name || !(price > 0)) { skipped++; continue; }
    const isHidden = o.showWeb !== true;
    const photo = typeof o.img === 'string' && o.img.startsWith('data:') ? o.img : null;
    const item = {
      id: 'old-' + o.id,
      name: String(o.name).trim(),
      group: CAT,
      sub: '',
      basePrice: round2(price),
      stock: Math.max(0, Math.floor(Number(o.qty) || 0)),
      unit: null,
      sizes: false,
      art: 'flat',
      colors: [o.color || '#B8842E', '#E7C878'],
      tag: o.newTag ? 'New' : '',
      preorder: false,
      desc: o.desc || '',
      hidden: isHidden
    };
    const colours = (o.colorOptions || []).filter(c => c && c.name).map(c => ({ label: String(c.name), price: round2(price) }));
    if (colours.length) item.colorOptions = colours;
    if (photo) { item.photo = await shrinkSrc(photo, 600, 0.72); item.thumb = await shrinkSrc(photo, 300, 0.72); }
    if (db) {
      // Cloud: wait for each save and count the failures (the screen then shows what the server said)
      try {
        await fsLib.setDoc(fsLib.doc(db, 'items', item.id), clean(item));
        added++;
      } catch (err) {
        failed++;
        if (!firstErr) firstErr = err.message || String(err);
      }
    } else {
      putDoc('items', item);
      added++;
    }
    if (isHidden) hidden++;
    if ((added + failed) % 10 === 0) msg.textContent = `Importing… ${added + failed} of ${list.length}`;
  }
  // --- invoices (bill numbers and dates are kept; stock is not changed again)
  const itemIds = new Set(oldItems.filter(o => o && o.name && Number(o.price) > 0).map(o => 'old-' + o.id));
  let invAdded = 0, invFailed = 0;
  const haveBills = new Set(S.invoices.map(i => Number(i.billNo)));
  let invSkipped = 0;
  for (const o of oldInvoices) {
    if (sheet && haveBills.has(Number(String(o.invoiceNo).replace(/\D/g, '')))) { invSkipped++; continue; }
    const lines = (o.lines || []).map(l => {
      const qty = Number(l.qty) || 0;
      const rate = Number(l.price) || 0;
      const variant = [l.variant, l.sizePick, l.colorPick].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ');
      return { itemId: itemIds.has('old-' + l.itemId) ? 'old-' + l.itemId : null, name: String(l.name || ''), variant, qty, rate, amount: round2(Number(l.amount) || qty * rate) };
    });
    const discount = o.adjustType === 'discount' ? (Number(o.adjustAmount) || 0) : 0;
    const adjustments = o.adjustType && o.adjustType !== 'discount' ? (Number(o.adjustAmount) || 0) : 0;
    const subtotal = round2(Number(o.subtotal) || lines.reduce((t, l) => t + l.amount, 0));
    const inv = {
      id: 'old-inv-' + o.id,
      billNo: Number(String(o.invoiceNo || '').replace(/\D/g, '')) || 0,
      createdAt: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? new Date(o.date + 'T12:00:00+05:00').toISOString() : new Date().toISOString(),
      client: { name: o.clientName || '', phone: o.phone || '', address: o.address || '' },
      lines,
      delivery: Number(o.deliveryCharges) || 0,
      adjustments,
      discount,
      subtotal,
      total: round2(Number(o.total) || 0),
      sentOn: null,
      orderId: null,
      imported: true
    };
    try {
      if (db) await fsLib.setDoc(fsLib.doc(db, 'invoices', inv.id), clean(inv));
      else putDoc('invoices', inv);
      invAdded++;
      haveBills.add(inv.billNo);
    } catch (err) {
      invFailed++;
      if (!firstErr) firstErr = err.message || String(err);
    }
  }
  msg.textContent = `Saved ${added} items under ${CAT} (${hidden} hidden on the website${skipped ? `, ${skipped} skipped` : ''}${failed ? `, ${failed} FAILED` : ''}). Invoices: ${invAdded} saved${invSkipped ? `, ${invSkipped} already in the app` : ''}${invFailed ?`, ${invFailed} FAILED` : ''}${(failed || invFailed) ? `: ${firstErr}` : ''}.`;
  toast('Import done');
}
$('#page-data').addEventListener('click', (e) => {
  if (e.target.id !== 'importBtn') return;
  const file = $('#importFile').files[0];
  if (!file) { $('#importMsg').textContent = 'Choose the backup file first.'; return; }
  importBackup(file);
});


/* ---------- Inventory list (price and stock can be changed right here) ---------- */
function optionSummary(i) {
  return [
    i.unit === 'pc' ? 'Pack' : i.unit === 'len' ? 'Length' : '',
    (i.sizeOptions && i.sizeOptions.length) || i.sizes ? 'Size' : '',
    (i.colorOptions && i.colorOptions.length) || i.colorOpts ? 'Colour' : ''
  ].filter(Boolean).join(' · ') || 'Fixed';
}
function unitWord(i) { return i.unit === 'len' ? 'm' : 'pc'; }
function money0(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
function renderInventory() {
  const q = ($('#invSearch').value || '').trim().toLowerCase();
  const list = S.items.filter(i => !q || (i.name + ' ' + i.group + ' ' + (i.sub || '')).toLowerCase().includes(q));
  const pre = S.store.prebooking !== false;
  const pb = $('#preBookBtn');
  pb.textContent = 'Pre-Booking: ' + (pre ? 'ON' : 'OFF');
  pb.classList.toggle('on', pre);
  $('#invList').innerHTML = `
    <div class="stk-table">
      <div class="stk-hd"><span>Website</span><span></span><span>Item name</span><span>Quantity we have</span><span>Price per unit</span><span>Stock value</span><span></span></div>
      ${list.map(i => {
        const stock = Number(i.stock) || 0, price = Number(i.basePrice) || 0, w = unitWord(i);
        return `<div class="stk-row ${stock <= 6 ? 'row-low' : ''}">
          <label class="show-cell"><span class="switch"><input type="checkbox" data-inv-show="${esc(i.id)}" ${i.hidden ? '' : 'checked'} aria-label="Show on website"><span class="slider"></span></span><small class="muted">${i.hidden ? 'Hidden' : 'Shown'}</small></label>
          <img class="thumb" src="${esc(i.thumb || PH)}" alt="" loading="lazy">
          <div class="iname"><strong>${esc(i.name)}</strong>
            ${i.tag ? ` <span class="pill">${esc(i.tag)}</span>` : ''}${i.preorder ? ' <span class="pill">Pre-book</span>' : ''}${i.salePct ? ` <span class="pill">Sale ${i.salePct}%</span>` : ''}
            <small class="muted">${esc(i.group)}${i.sub ? ' › ' + esc(i.sub) : ''}</small></div>
          <div class="qty-cell"><input type="number" min="0" step="1" value="${stock}" data-inv-stock="${esc(i.id)}" aria-label="Stock"> <span class="muted">${w}</span>
            ${stock === 0 ? '<span class="pill low">Out of stock</span>' : ''}</div>
          <div class="price-cell mono">Rs. <input type="number" min="0" step="0.01" value="${price}" data-inv-price="${esc(i.id)}" aria-label="Price"> / ${w}</div>
          <div class="mono">Rs. ${money0(stock * price)}</div>
          <div class="acts">
            <button class="btn sm" type="button" data-view-orders="${esc(i.id)}">View Orders</button>
            <button class="btn sm" type="button" data-item-act="edit" data-id="${esc(i.id)}">Edit</button>
            <button class="btn sm danger" type="button" data-item-act="remove" data-id="${esc(i.id)}">Delete</button>
          </div>
        </div>`;
      }).join('') || '<p class="muted pad">No items yet. Press + Add Item to add your first one.</p>'}
    </div>`;
}
$('#invSearch').addEventListener('input', renderInventory);
$('#page-inventory').addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.invPrice !== undefined) {
    const it = findItem(t.dataset.invPrice);
    if (!it) return;
    putDoc('items', { ...it, basePrice: round2(Math.max(0, Number(t.value) || 0)) });
    toast('Price updated');
    return;
  }
  if (t.dataset.invStock !== undefined) {
    const it = findItem(t.dataset.invStock);
    if (!it) return;
    putDoc('items', { ...it, stock: Math.max(0, parseInt(t.value, 10) || 0) });
    toast('Stock updated');
    return;
  }
  if (t.dataset.invShow !== undefined) {
    const it = findItem(t.dataset.invShow);
    if (!it) return;
    putDoc('items', { ...it, hidden: !t.checked });
    toast(t.checked ? 'Shown on the website' : 'Hidden from the website');
  }
});
// Bills and website orders that contain this item
function openViewOrders(id) {
  const it = findItem(id);
  if (!it) return;
  const qtyIn = (lines) => lines.filter(l => l.itemId === id).reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const billRows = S.invoices.filter(inv => inv.lines.some(l => l.itemId === id)).map(inv => {
    const st = billStatus(inv);
    return `<tr><td>JSK-${inv.billNo}</td><td>${karachiDate(inv.createdAt)}</td><td>${esc(inv.client?.name || '')}</td><td class="num">${qtyIn(inv.lines)}</td><td><span class="pill ${st.cls}">${esc(st.label)}</span></td></tr>`;
  });
  const orderRows = S.orders.filter(o => (o.lines || []).some(l => l.itemId === id)).map(o =>
    `<tr><td>Website order</td><td>${karachiDate(o.createdAt)}</td><td>${esc(o.customer?.name || '')}</td><td class="num">${qtyIn(o.lines)}</td><td><span class="pill">${esc(o.status)}</span></td></tr>`);
  const rows = [...orderRows, ...billRows].join('');
  openModal(`<h2 style="font-family:Fraunces,serif;margin:0 0 10px">Orders for ${esc(it.name)}</h2>
    ${rows ? `<div style="overflow-x:auto"><table><thead><tr><th>Bill / order</th><th>Date</th><th>Client</th><th class="num">Qty</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="muted">No bills or website orders for this item yet.</p>'}`);
}
$('#page-inventory').addEventListener('click', (e) => {
  if (e.target.closest('#preBookBtn')) {
    S.store.prebooking = !(S.store.prebooking !== false);
    saveStore();
    renderInventory();
    toast('Pre-booking ' + (S.store.prebooking ? 'ON' : 'OFF'));
    return;
  }
  if (e.target.closest('[data-go-bulk]')) { bulk = freshBulk(); go('bulk-invoice'); return; }
  const vo = e.target.closest('[data-view-orders]');
  if (vo) { openViewOrders(vo.dataset.viewOrders); return; }
  const b = e.target.closest('[data-item-act]');
  if (!b) return;
  if (b.dataset.itemAct === 'new') go('item-new');
  else if (b.dataset.itemAct === 'edit') openItemModal(b.dataset.id);
  else if (b.dataset.itemAct === 'remove') {
    const it = findItem(b.dataset.id);
    if (it && confirm(`Remove "${it.name}" from the inventory? Past bills keep their lines.`)) {
      removeDoc('items', it.id);
      toast('Item removed');
    }
  }
});
$('#page-item-new').addEventListener('click', (e) => {
  if (e.target.closest('[data-item-act="back"]')) go('inventory');
});

const MAX_ITEM_PHOTOS = 4;
let itemPhotos = [];   // [{ photo, thumb }], first one is the main photo

function subsFor(group) {
  return catList().find(c => c.name === group)?.subs || [];
}

function openItemModal(id) {
  const it = id ? S.items.find(x => x.id === id) : null;
  itemPhotos = it?.photo ? [{ photo: it.photo, thumb: it.thumb }, ...(it.gallery || []).map(x => ({ ...x }))] : [];
  const body = openModal(`
    <h2>${it ? 'Edit item' : 'New item'}</h2>
    <form id="itemForm" class="item-form">
      <section class="item-sec">
        <h4>Basics</h4>
        <div class="form-grid">
          <label class="full">Item name<input name="name" required value="${esc(it?.name || '')}" placeholder="e.g. Golden Ball"></label>
          <label>Category<select name="group">${groupOptions(it?.group)}</select></label>
          <label>Subcategory<select name="sub"></select></label>
          <label>Tag<select name="tag">${['', 'New', 'Bestseller'].map(t => `<option value="${t}" ${(it?.tag || '') === t ? 'selected' : ''}>${t || 'None'}</option>`).join('')}</select></label>
          <label>Picture style<select name="art">${['flat', 'strand', 'cluster'].map(a => `<option ${(it?.art || 'flat') === a ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        </div>
      </section>
      <section class="item-sec">
        <h4>Price and stock</h4>
        <div class="form-grid">
          <label>Base price (Rs.)<input name="basePrice" type="number" min="0.01" step="0.01" required value="${it?.basePrice ?? ''}"></label>
          <label>Stock<input name="stock" type="number" min="0" step="1" value="${it?.stock ?? 0}"></label>
          <label>Pack type<select name="unit">
            <option value="">Fixed</option>
            <option value="pc" ${it?.unit === 'pc' ? 'selected' : ''}>Pieces (1 / 3 / 6 / 12)</option>
            <option value="len" ${it?.unit === 'len' ? 'selected' : ''}>Length (1 / 5 / 10 / 25 m)</option>
          </select></label>
          <label class="check"><input type="checkbox" name="preorder" ${it?.preorder ? 'checked' : ''}> Open for pre-booking</label>
        </div>
      </section>
      <section class="item-sec">
        <h4>Photos <span class="muted">first one is the main photo, up to ${MAX_ITEM_PHOTOS}</span></h4>
        <div class="photo-strip" id="photoStrip"></div>
        <label class="btn sm photo-add">+ Add photos<input type="file" id="photoInput" accept="image/*" multiple hidden></label>
        <div class="form-error" id="photoErr"></div>
      </section>
      <section class="item-sec">
        <h4>Details</h4>
        <label class="full">Description<textarea name="desc" rows="3">${esc(it?.desc || '')}</textarea></label>
      </section>
      <section class="item-sec">${variantBoxHTML(it || {})}</section>
      <div class="form-error" id="itemErr"></div>
      <div class="item-actions">
        <span>${it ? '<button class="btn danger" type="button" id="itemDelete">Delete item</button>' : ''}</span>
        <span style="display:flex;gap:8px"><button class="btn" type="button" data-close>Cancel</button><button class="btn gold" type="submit">Save item</button></span>
      </div>
    </form>`);

  const form = $('#itemForm', body);
  const subSel = form.querySelector('[name=sub]');
  const fillSubs = (keep) => {
    const subs = subsFor(form.group.value);
    const list = [...subs];
    if (keep && !list.includes(keep)) list.push(keep);
    subSel.innerHTML = `<option value="">None</option>` + list.map(x => `<option ${x === keep ? 'selected' : ''}>${esc(x)}</option>`).join('');
  };
  fillSubs(it?.sub || '');
  form.group.addEventListener('change', () => fillSubs(''));

  const drawPhotos = () => {
    $('#photoStrip', body).innerHTML = itemPhotos.length ? itemPhotos.map((x, i) => `
      <div class="photo-tile ${i === 0 ? 'is-main' : ''}">
        <img src="${x.thumb || x.photo}" alt="Photo ${i + 1}">
        ${i === 0 ? '<span class="photo-badge">Main</span>' : `<button type="button" class="photo-act" data-main="${i}">Make main</button>`}
        <button type="button" class="photo-x" data-rm="${i}" aria-label="Remove photo ${i + 1}">✕</button>
      </div>`).join('') : '<p class="muted">No photos yet. Add at least one so the shop shows the real item.</p>';
  };
  drawPhotos();
  $('#photoStrip', body).addEventListener('click', (e) => {
    const main = e.target.closest('[data-main]');
    const rm = e.target.closest('[data-rm]');
    if (main) { const [m] = itemPhotos.splice(+main.dataset.main, 1); itemPhotos.unshift(m); drawPhotos(); }
    if (rm) { itemPhotos.splice(+rm.dataset.rm, 1); drawPhotos(); }
  });
  $('#photoInput', body).addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    const room = MAX_ITEM_PHOTOS - itemPhotos.length;
    $('#photoErr', body).textContent = files.length > room ? `Only ${Math.max(0, room)} more photo${room === 1 ? '' : 's'} fit (max ${MAX_ITEM_PHOTOS}).` : '';
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        const photo = await compress(file, 1000, 0.75);
        const thumb = await compress(file, 300, 0.8);
        itemPhotos.push({ photo, thumb });
        drawPhotos();
      } catch (ex) { $('#photoErr', body).textContent = ex.message; }
    }
  });

  form.addEventListener('submit', (e) => saveItem(e, it));
  $('#itemDelete', body)?.addEventListener('click', () => {
    if (confirm('Delete this item? Past invoices keep their lines.')) {
      removeDoc('items', it.id);
      closeModal();
      toast('Item deleted');
    }
  });
}

// Compress a photo to a JPEG data URL (for the full photo and the list thumbnail)
function compress(file, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
    img.src = url;
  });
}

// Store photos once: main photo in photo/thumb, the others in gallery. Returns an error text if too big.
function applyPhotos(obj, list) {
  delete obj.photos;
  delete obj.gallery;
  delete obj.photo;
  delete obj.thumb;
  if (list.length) {
    obj.photo = list[0].photo;
    obj.thumb = list[0].thumb;
    if (list.length > 1) obj.gallery = list.slice(1);
  }
  const size = JSON.stringify(obj).length;
  return size > 950000 ? 'These photos are too big to save together. Use smaller photos or fewer of them (about 3 is safe).' : '';
}

// Save the item. Photos are the list held in itemPhotos (main photo first).
function saveItem(e, prev) {
  e.preventDefault();
  const f = e.target;
  const err = $('#itemErr');
  err.textContent = '';
  const name = f.name.value.trim();
  const basePrice = Number(f.basePrice.value);
  if (!name) { err.textContent = 'Enter the item name.'; return; }
  if (!(basePrice > 0)) { err.textContent = 'Enter a base price above zero.'; return; }
  const next = {
    id: prev?.id || uid(),
    name,
    group: f.group.value,
    sub: f.sub.value,
    basePrice: round2(basePrice),
    stock: Math.max(0, parseInt(f.stock.value, 10) || 0),
    unit: f.unit.value || null,
    art: f.art.value,
    colors: prev?.colors || ['#B8842E', '#E7C878'],
    tag: f.tag.value,
    preorder: f.preorder.checked,
    desc: f.desc.value.trim(),
    hidden: !!prev?.hidden, featured: !!prev?.featured, salePct: prev?.salePct || 0
  };
  Object.assign(next, readVariants(f.querySelector('.variant-box')));
  const photoErr = applyPhotos(next, itemPhotos);
  if (photoErr) { err.textContent = photoErr; return; }
  putDoc('items', next);
  closeModal();
  toast(prev ? 'Item saved' : 'Item added');
}

// Boot
if (CLOUD_ON) {
  try {
    await loadCloudLibs();
    // Opens the app when someone is signed in, shows the sign-in form otherwise
    authLib.onAuthStateChanged(auth, user => { if (user) startApp(); else showLock(); });
  } catch (ex) {
    showLock();
    $('#authError').textContent = 'Could not connect to Firebase: ' + ex.message;
  }
} else {
  if (isAuthed()) startApp(); else showLock();
}

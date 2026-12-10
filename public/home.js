const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kes = n => 'KES ' + Number(n || 0).toLocaleString('en-KE');
let products = [], meta = {}, cat = 'All';
const waNum = () => String(meta.support_phone || '').replace(/\D/g, '');
function draw() {
  const q = ($('#hq').value || '').toLowerCase();
  const list = products.filter(p => (cat === 'All' || p.category === cat) && (!q || `${p.name} ${p.brand || ''} ${p.category || ''}`.toLowerCase().includes(q)));
  $('#hempty').classList.toggle('hidden', list.length > 0);
  const wa = waNum(), biz = meta.business_name || 'SmartShop';
  $('#hgrid').innerHTML = list.map(p => {
    const disc = p.compare_at_price && +p.compare_at_price > +p.price ? Math.round((1 - p.price / p.compare_at_price) * 100) : 0;
    const img = p.image_url || (p.images && p.images[0]) || '';
    const msg = encodeURIComponent(`Hi ${biz}, I'm interested in "${p.name}" (${kes(p.price)}). Is it available?`);
    return `<article class="card pcard"><div class="pimg">${img ? `<img src="${esc(img)}" alt="${esc(p.name)}" loading="lazy" width="640" height="400">` : ''}${disc ? `<span class="tag pdisc">-${disc}%</span>` : ''}</div>
    <div class="pbody"><p class="pcat">${esc(p.category || '')}</p><h3>${esc(p.name)}</h3>${p.brand ? `<p class="pbrand">${esc(p.brand)}${p.model ? ' · ' + esc(p.model) : ''}</p>` : ''}
    <p class="pprice">${kes(p.price)}${disc ? ` <s>${kes(p.compare_at_price)}</s>` : ''}</p>
    <button type="button" class="btn order" data-o="${p.id}" ${p.available > 0 ? '' : 'disabled'}>${p.available > 0 ? 'Order now' : 'Out of stock'}</button>${wa ? `<a class="btn ghost order" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${msg}">Ask on WhatsApp</a>` : '<span class="hint">Chat us on WhatsApp to order</span>'}</div></article>`;
  }).join('');
}
async function load() {
  const [ps, m] = await Promise.all([
    fetch('/api/public/products').then(r => r.json()),
    fetch('/api/public/meta').then(r => r.json()).catch(() => ({})),
  ]);
  products = Array.isArray(ps) ? ps : [];
  meta = m || {};
  if (meta.business_name) { document.title = meta.business_name + ' — Shop'; const hb = $('#hbrand'); if (hb) hb.textContent = meta.business_name; }
  $('#hs-count').textContent = products.length;
  const cats = ['All', ...new Set(products.map(p => p.category).filter(Boolean))];
  $('#hs-cat').textContent = cats.length - 1;
  $('#hchips').innerHTML = cats.map(c => `<button type="button" class="chip ${c === cat ? 'on' : ''}" data-c="${esc(c)}" aria-pressed="${c === cat}">${esc(c)}</button>`).join('');
  $('#hchips').querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cat = b.dataset.c; $('#hchips').querySelectorAll('.chip').forEach(x => { x.classList.toggle('on', x.dataset.c === cat); x.setAttribute('aria-pressed', x.dataset.c === cat); }); draw(); });
  const wa = waNum(), wb = $('#wabtn');
  if (wa) { wb.href = `https://wa.me/${wa}?text=${encodeURIComponent('Hi ' + (meta.business_name || 'SmartShop') + ', I have a question')}`; wb.classList.remove('hidden'); }
  draw();
}
let orderProd = null;
function openOrder(id) {
  const p = products.find(x => x.id == id); if (!p) return;
  orderProd = p;
  $('#otitle').textContent = 'Order — ' + p.name;
  $('#osummary').textContent = `${kes(p.price)}${p.compare_at_price && +p.compare_at_price > +p.price ? ` (was ${kes(p.compare_at_price)})` : ''} · ${p.available} in stock`;
  $('#oerr').textContent = '';
  $('#omodal').classList.remove('hidden');
  if (matchMedia('(pointer:fine)').matches) $('#oform').querySelector('input')?.focus();
}
$('#hgrid').onclick = e => { const b = e.target.closest('[data-o]'); if (b) openOrder(+b.dataset.o); };
$('#oclose').onclick = () => $('#omodal').classList.add('hidden');
$('#omodal').addEventListener('click', e => { if (e.target.id === 'omodal') e.currentTarget.classList.add('hidden'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#omodal').classList.add('hidden'); });
$('#oform').onsubmit = async e => {
  e.preventDefault();
  const fd = new FormData(e.target), btn = $('#osubmit'), old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Sending…'; $('#oerr').textContent = '';
  try {
    const r = await fetch('/api/public/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product_id: orderProd.id, qty: fd.get('qty'), name: fd.get('name'), phone: fd.get('phone'), email: fd.get('email'), address: fd.get('address') }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Could not place order');
    $('#omodal').classList.add('hidden'); e.target.reset();
    const t = $('#toast'); t.textContent = d.message; t.style.display = 'block'; setTimeout(() => t.style.display = 'none', 6000);
  } catch (err) { $('#oerr').textContent = err.message; }
  finally { btn.disabled = false; btn.textContent = old; }
};
$('#hq').addEventListener('input', draw);
load().then(() => { const m = location.hash.match(/^#order-(\d+)$/); if (m) openOrder(+m[1]); }).catch(() => { $('#hgrid').innerHTML = '<div class="card"><p class="empty">Could not load products — please refresh.</p></div>'; });

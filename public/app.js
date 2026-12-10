const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kes = n => 'KES ' + Number(n || 0).toLocaleString('en-KE');
const dt = s => new Date(s).toLocaleString('en-KE', { dateStyle: 'short', timeStyle: 'short' });
let me, timer, view, navSeq = 0;
async function api(p, o = {}) {
  const r = await fetch('/api' + p, { method: o.method || 'GET', headers: o.body ? { 'Content-Type': 'application/json' } : {}, body: o.body ? JSON.stringify(o.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && p !== '/auth/login') { showLogin(); throw new Error('Login required'); }
  if (!r.ok) throw new Error(d.error || 'Error'); return d;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; setTimeout(() => t.style.display = 'none', 3000); }
const tryit = async f => { try { return await f(); } catch (e) { toast(e.message); } };
const ic = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICONS = {
  Overview: ic('<path d="M3 11l9-8 9 8"/><path d="M5 9.5V20h14V9.5"/>'),
  Orders: ic('<path d="M6 8h15l-1.5 9h-12z"/><path d="M6 8L5 4H2"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>'),
  Customers: ic('<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"/><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.1"/><path d="M17 15.2c2.3.5 4 2.1 4 4.8"/>'),
  Chats: ic('<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z"/>'),
  Products: ic('<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>'),
  Inventory: ic('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'),
  Payments: ic('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/>'),
  Staff: ic('<circle cx="10" cy="8" r="3.5"/><path d="M4 20c0-3 2.5-5 6-5 1.2 0 2.3.2 3.2.7"/><path d="M15.5 17.5l2 2 4-4.5"/>'),
  Settings: ic('<path d="M4 8h9M19 8h1M4 16h3M13 16h7"/><circle cx="16" cy="8" r="2.2"/><circle cx="10" cy="16" r="2.2"/>'),
  Audit: ic('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>'),
  More: ic('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'),
};
const tag = s => `<span class="tag ${esc(s)}">${esc(s)}</span>`;
const table = (cols, rows) => `<div class="wrap card"><table><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr>${rows.join('') || `<tr><td colspan="${cols.length}"><span class="empty">No records yet</span></td></tr>`}</table></div>`;
function form(title, fields, onSubmit) {
  $('#mt').textContent = title;
  $('#mf').innerHTML = fields.map(f => `<label>${esc(f.label)}${f.req ? ' <span class="req" aria-hidden="true">*</span>' : ''}` + (f.type === 'textarea' ? `<textarea name="${f.k}" rows="4">${esc(f.v)}</textarea>` : f.type === 'select' ? `<select name="${f.k}">${f.options.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(f.v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>` : f.type === 'image' ? `<input type="hidden" name="${f.k}" value="${esc(f.v)}"><input type="file" accept="image/*" data-up="${f.k}"${f.req ? ` aria-required="true" aria-describedby="hint-${f.k}"` : ''}>${f.req ? `<small class="hint" id="hint-${f.k}">Required — upload a clear product photo.</small>` : ''}<img class="prev ${f.v ? '' : 'hidden'}" src="${esc(f.v)}"><button type="button" class="btn ghost sm" data-lib="${f.k}">Choose from library</button><div class="lib hidden" id="lib-${f.k}"></div>` : `<input name="${f.k}" type="${f.type || 'text'}" value="${esc(f.v)}" step="any">`) + '</label>').join('') + '<button class="btn">Save</button> <button type="button" class="btn ghost" id="cx">Cancel</button>';
  $('#modal').classList.remove('hidden'); if (matchMedia('(pointer:fine)').matches) $('#mf').querySelector('input,select,textarea')?.focus(); $('#cx').onclick = () => $('#modal').classList.add('hidden');
  $('#mf').querySelectorAll('[data-up]').forEach(i => i.onchange = () => tryit(async () => {
    const fd = new FormData(); fd.append('file', i.files[0]);
    const r = await fetch('/api/upload', { method: 'POST', body: fd }), d = await r.json(); if (!r.ok) throw new Error(d.error);
    $('#mf').elements[i.dataset.up].value = d.url; const im = i.parentElement.querySelector('img.prev'); im.src = d.url; im.classList.remove('hidden');
  }));
  $('#mf').querySelectorAll('[data-lib]').forEach(b => b.onclick = () => tryit(async () => {
    const box = $('#mf').querySelector('#lib-' + b.dataset.lib);
    if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
    if (!box.dataset.loaded) { const items = await api('/images'); box.innerHTML = items.length ? items.map(it => `<button type="button" class="libitem" data-url="${esc(it.url)}" title="${esc(it.name || 'Contabo image')}"><img src="${esc(it.url)}" width="82" height="82" alt="${esc(it.name || 'Product image')}" loading="lazy">${it.name ? `<small>Used by ${esc(it.name)}</small>` : '<small>Library</small>'}</button>`).join('') : '<small class="hint">No images in Contabo yet — upload a photo above.</small>'; box.dataset.loaded = 1;
      box.querySelectorAll('[data-url]').forEach(t => t.onclick = () => { $('#mf').elements[b.dataset.lib].value = t.dataset.url; const im = $('#mf').querySelector('img.prev'); im.src = t.dataset.url; im.classList.remove('hidden'); box.classList.add('hidden'); }); }
    box.classList.remove('hidden');
  }));
  $('#mf').onsubmit = e => { e.preventDefault(); const fd = new FormData(e.target);
    for (const f of fields) if (f.req && f.type === 'image' && !String(fd.get(f.k) || '').trim()) { toast('Product picture is required — upload a photo first.'); e.target.querySelector(`[data-up="${f.k}"]`)?.focus(); return; }
    tryit(async () => { const btn = e.target.querySelector('button:not([type="button"])'); const old = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; } try { await onSubmit(Object.fromEntries(fd)); $('#modal').classList.add('hidden'); go(view); } finally { if (btn) { btn.disabled = false; btn.textContent = old; } } }); };
}
const pages = {
  async Overview(v) {
    const s = await api('/stats');
    v.innerHTML = `<div class="grid">${[['Revenue today', s.today.revenue, 'kes', ic('<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>')], ['Orders today', s.today.orders, '', ICONS.Orders], ['Total revenue', s.all.revenue, 'kes', ic('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>')], ['To fulfil', s.toFulfil, '', ic('<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 5-5.5"/>')], ['Customers', s.customers, '', ICONS.Customers]].map(x => `<div class="card stat"><span class="sic">${x[3]}</span><span>${x[0]}</span><b data-count="${x[1]}" ${x[2] ? 'data-fmt="kes"' : ''}>${x[2] ? kes(x[1]) : esc(x[1])}</b></div>`).join('')}</div>
    <div class="card"><b>Sales (14 days)</b><canvas id="ch" role="img" aria-label="Revenue chart for the last 14 days"></canvas></div><div class="grid" style="margin-top:14px"><div class="card"><b>Low stock</b>${s.low.map(p => `<p>${esc(p.name)} — <b>${p.available}</b></p>`).join('') || '<p>All good</p>'}</div><div class="card"><b>Top products</b>${s.top.map(p => `<p>${esc(p.name)} — ${p.qty} sold</p>`).join('') || '<p>No sales yet</p>'}</div></div>`;
    // count-up numbers (skipped under reduced motion)
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) v.querySelectorAll('[data-count]').forEach(el => { const target = Number(el.dataset.count) || 0, isKes = el.dataset.fmt === 'kes', t0 = performance.now(); const tick = t => { const p = Math.min(1, (t - t0) / 750), e = 1 - Math.pow(1 - p, 3), val = Math.round(target * e); el.textContent = isKes ? kes(val) : val.toLocaleString('en-KE'); if (p < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    const c = $('#ch'), x = c.getContext('2d'), W = c.width = c.clientWidth * 2, H = c.height = 400, mx = Math.max(1, ...s.series.map(d => d.revenue)), bw = W / s.series.length;
    const drawChart = p => { x.clearRect(0, 0, W, H); x.fillStyle = '#22d3ee'; x.font = '20px monospace'; x.shadowColor = 'rgba(0,229,255,.55)'; x.shadowBlur = 8; s.series.forEach((d, i) => { const h = d.revenue / mx * (H - 60) * p; x.fillRect(i * bw + 6, H - 30 - h, bw - 12, h); if (p > .9) { x.fillStyle = '#7fa5bd'; x.shadowBlur = 0; x.fillText(d.day.slice(0, 2), i * bw + 8, H - 8); x.fillStyle = '#22d3ee'; x.shadowBlur = 8; } }); x.shadowBlur = 0; };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) drawChart(1); else { const t0 = performance.now(); const step = t => { const p = Math.min(1, (t - t0) / 700), e = 1 - Math.pow(1 - p, 3); drawChart(e); if (p < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }
  },
  async Products(v) {
    const cats = await api('/categories');
    // 5-step product wizard: Basic -> Images -> Specifications -> Pricing/stock -> Review & publish.
    const productForm = async (p, copy = false) => {
      const meta = await api('/products/meta');
      const src = copy ? { ...p, name: p.name + ' (copy)', stock: 0, status: 'draft' } : (p || {});
      const catById = id => meta.categories.find(c => c.id == id);
      const lockedCat = catById(src.category_id);
      const d = {
        name: src.name || '', brand: src.brand_name || '', model: src.model || '', description: src.description || '', key_features: src.key_features || '',
        topcat: lockedCat?.parent_id ? String(lockedCat.parent_id) : (src.category_id ? String(src.category_id) : ''),
        subcat: lockedCat?.parent_id ? String(src.category_id) : '',
        images: [...(Array.isArray(src.images) && src.images.length ? src.images : (src.image_url ? [src.image_url] : []))],
        price: src.price ?? '', compare_at_price: src.compare_at_price ?? '', stock: src.stock ?? 0, low_stock_at: src.low_stock_at ?? 5,
        sku: src.sku || '', condition: src.condition || 'new', attributes: { ...(src.attributes || {}) },
        weight: src.weight || '', dimensions: src.dimensions || '', shipping_class: src.shipping_class || '', dispatch_time: src.dispatch_time || '',
        return_eligible: src.return_eligible !== false, status: src.status || 'published',
      };
      let step = 1, libLoaded = false;
      const leaf = () => d.subcat || d.topcat;
      const catName = id => { const c = catById(id); return c ? (c.parent_id ? `${catById(c.parent_id)?.name || ''} / ${c.name}` : c.name) : '—'; };
      const attrDefs = () => {
        const seenK = {}, out = [];
        for (const cid of [d.topcat, leaf()]) for (const a of (meta.attributeDefs[cid] || [])) if (!seenK[a.key]) { seenK[a.key] = 1; out.push(a); }
        return out.length ? out : [['Colour'], ['Size'], ['Weight'], ['Material'], ['Warranty']].map(([k]) => ({ key: k, label: k, type: 'text' }));
      };
      const fld = (label, inner) => `<label>${label}${inner}</label>`;
      const inp = (k, v, attrs = '') => `<input data-k="${k}" name="${k}" value="${esc(v)}" ${attrs}>`;
      function stepHtml() {
        if (step === 1) return `<p class="hint">Step 1 of 5 — Basic details. Enter the product name, category and brand.</p>
          ${fld('Product name *', inp('name', d.name, 'required placeholder="e.g. Samsung Galaxy A16"'))}
          ${fld('Category *', `<div class="selrow"><select data-k="topcat" name="topcat"><option value="">— select —</option>${meta.categories.filter(c => !c.parent_id).map(c => `<option value="${c.id}" ${String(c.id) === String(d.topcat) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><button type="button" class="btn sm ghost" id="waddcat" aria-label="Add a new top-level category">+</button></div><div class="selrow hidden" id="rowcat"><input id="newcat" placeholder="New category name" aria-label="New category name"><button type="button" class="btn sm" id="newcatadd">Add</button></div>${!meta.categories.some(c => !c.parent_id) ? '<small class="hint">No categories yet — use + to add your first one.</small>' : ''}`)}
          ${fld('Subcategory', `<div class="selrow"><select data-k="subcat" name="subcat"><option value="">— none —</option>${meta.categories.filter(c => c.parent_id && String(c.parent_id) === String(d.topcat)).map(c => `<option value="${c.id}" ${String(c.id) === String(d.subcat) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><button type="button" class="btn sm ghost" id="waddsub" aria-label="Add a subcategory" ${d.topcat ? '' : 'disabled'}>+</button></div><div class="selrow hidden" id="rowsub"><input id="newsub" placeholder="New subcategory name" aria-label="New subcategory name"><button type="button" class="btn sm" id="newsubadd">Add</button></div>${d.topcat && !meta.categories.some(c => c.parent_id && String(c.parent_id) === String(d.topcat)) ? '<small class="hint">No subcategories yet — use + to add one.</small>' : ''}`)}
          ${fld('Brand', `<input data-k="brand" name="brand" list="brandlist" placeholder="Type a brand name…" value="${esc(d.brand)}" aria-describedby="brandhint"><datalist id="brandlist">${meta.brands.map(b => `<option value="${esc(b.name)}">`).join('')}</datalist><small class="hint" id="brandhint">Start typing to pick an existing brand, or type a new name — it will be saved.</small>`)}
          ${fld('Model', inp('model', d.model))}
          ${fld('Key features / highlights', `<textarea data-k="key_features" rows="3" placeholder="One per line">${esc(d.key_features)}</textarea>`)}
          ${fld('Description', `<textarea data-k="description" rows="4">${esc(d.description)}</textarea>`)}`;
        if (step === 2) return `<p class="hint">Step 2 of 5 — Product images (${d.images.length}/6). First image is the main picture.</p>
          <label>Main + additional images *</label>
          <input type="file" id="wup" accept="image/*" aria-describedby="imghint"><small class="hint" id="imghint">Upload to Contabo, or pick from the library below.</small>
          <button type="button" class="btn ghost sm" id="wlib">Choose from library</button><div class="lib hidden" id="wlibbox"></div>
          <div class="lib" id="wimgs">${d.images.map((u, i) => `<div><img src="${esc(u)}" width="82" height="82" loading="lazy" alt="Product photo"><small>${i === 0 ? 'Main' : 'Image ' + (i + 1)}</small><div><button type="button" class="btn sm ghost" data-mv="${i}|-1" aria-label="Move earlier">◀</button> <button type="button" class="btn sm ghost" data-mv="${i}|1" aria-label="Move later">▶</button> <button type="button" class="btn sm red" data-rm="${i}" aria-label="Remove image">✕</button></div></div>`).join('') || '<small class="hint">No images yet.</small>'}</div>`;
        if (step === 3) return `<p class="hint">Step 3 of 5 — Specifications for ${esc(catName(leaf()))}.</p>`
          + attrDefs().map(a => fld(esc(a.label), a.type === 'select' ? `<select name="${esc(a.key)}" data-ak="${esc(a.key)}"><option value="">—</option>${(a.options || []).map(o => `<option ${String(o) === String(d.attributes[a.key] || '') ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input name="${esc(a.key)}" data-ak="${esc(a.key)}" value="${esc(d.attributes[a.key] || '')}">`)).join('')
          + `<h4>Delivery</h4>${fld('Weight', inp('weight', d.weight, 'placeholder="e.g. 1.2 kg"'))}${fld('Package dimensions', inp('dimensions', d.dimensions, 'placeholder="e.g. 30 × 20 × 10 cm"'))}${fld('Shipping class', `<select data-k="shipping_class" name="shipping_class">${['', 'Standard', 'Express', 'Heavy / freight'].map(o => `<option ${d.shipping_class === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`)}${fld('Dispatch time', inp('dispatch_time', d.dispatch_time, 'placeholder="e.g. Same day, 1–2 days"'))}<label><input type="checkbox" data-k="return_eligible" ${d.return_eligible ? 'checked' : ''} style="width:auto"> Return eligible</label>`;
        if (step === 4) return `<p class="hint">Step 4 of 5 — Pricing and stock.</p>
          ${fld('Selling price (KES) *', inp('price', d.price, 'type="number" min="0" step="any"'))}
          ${fld('Regular price (KES, optional — shows a discount when higher)', inp('compare_at_price', d.compare_at_price, 'type="number" min="0" step="any"'))}
          ${fld('Available quantity *', inp('stock', d.stock, 'type="number" min="0" step="1"'))}
          ${fld('Low-stock alert at', inp('low_stock_at', d.low_stock_at, 'type="number" min="0" step="1"'))}
          ${fld('Seller SKU / product code', inp('sku', d.sku))}
          ${fld('Condition', `<div class="radios">${['new', 'used', 'refurbished'].map(o => `<label><input type="radio" name="condition" data-k="condition" value="${o}" ${d.condition === o ? 'checked' : ''}> ${o[0].toUpperCase() + o.slice(1)}</label>`).join('')}</div>`)}`;
        const attrs = Object.entries(d.attributes).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
        return `<p class="hint">Step 5 of 5 — Review and submit.</p><div class="wrap card"><table>
          <tr><td><b>Name</b></td><td>${esc(d.name || '—')}</td></tr>
          <tr><td><b>Category</b></td><td>${esc(catName(leaf()))}</td></tr>
          <tr><td><b>Brand / model</b></td><td>${esc([d.brand, d.model].filter(Boolean).join(' ') || '—')}</td></tr>
          <tr><td><b>Price</b></td><td>${d.price === '' ? '—' : kes(d.price)}${d.compare_at_price ? ` <s>${kes(d.compare_at_price)}</s>` : ''}</td></tr>
          <tr><td><b>Stock / SKU</b></td><td>${esc(d.stock)} / ${esc(d.sku || '—')}</td></tr>
          <tr><td><b>Condition</b></td><td>${esc(d.condition)}</td></tr>
          <tr><td><b>Images</b></td><td>${d.images.length} on Contabo</td></tr>
          ${attrs ? `<tr><td><b>Specifications</b></td><td><table>${attrs}</table></td></tr>` : ''}</table></div>
          ${fld('Publishing', `<select data-k="status" name="status">${[['draft', 'Save as draft'], ['pending', 'Submit for approval'], ['published', 'Publish product'], ['archived', 'Archive (hide)']].map(([v, l]) => `<option value="${v}" ${d.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}`;
      }
      function validStep() {
        if (step === 1 && (!String(d.name || '').trim() || !leaf())) { toast(!String(d.name || '').trim() ? 'Product name is required.' : 'Category is required.'); return false; }
        if (step === 2 && !d.images.length) { toast('Main product picture is required — upload or pick from library.'); return false; }
        if (step === 4 && (!(Number(d.price) >= 0) || !(parseInt(d.stock, 10) >= 0))) { toast('Enter a valid selling price and quantity.'); return false; }
        return true;
      }
      function wireImages() {
        const addUrl = u => { if (d.images.includes(u)) return; if (d.images.length >= 6) { toast('Maximum 6 images.'); return; } d.images.push(u); };
        $('#wup').onchange = () => tryit(async () => { const f = $('#wup').files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); const r = await fetch('/api/upload', { method: 'POST', body: fd }), j = await r.json(); if (!r.ok) throw new Error(j.error); addUrl(j.url); render(); });
        $('#wlib').onclick = () => tryit(async () => { const box = $('#wlibbox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
          if (!libLoaded) { const items = await api('/images'); box.innerHTML = items.length ? items.map(it => `<button type="button" class="libitem" data-url="${esc(it.url)}"><img src="${esc(it.url)}" width="82" height="82" alt="${esc(it.name || 'Product image')}" loading="lazy">${it.name ? `<small>Used by ${esc(it.name)}</small>` : '<small>Library</small>'}</button>`).join('') : '<small class="hint">No images in Contabo yet — upload above.</small>'; libLoaded = true;
            box.querySelectorAll('[data-url]').forEach(t => t.onclick = () => { addUrl(t.dataset.url); box.classList.add('hidden'); render(); }); }
          box.classList.remove('hidden'); });
        $('#mf').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { d.images.splice(+b.dataset.rm, 1); render(); });
        $('#mf').querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const [i, dir] = b.dataset.mv.split('|').map(Number), j = i + dir; if (j < 0 || j >= d.images.length) return; const t = d.images[i]; d.images[i] = d.images[j]; d.images[j] = t; render(); });
      }
      function render() {
        $('#mt').textContent = (copy ? 'New product (copy)' : p ? 'Edit product' : 'Add a new product') + ` — Step ${step} of 5`;
        $('#mf').innerHTML = stepHtml() + `<div class="bar">${step > 1 ? '<button type="button" class="btn ghost" id="wback">Back</button>' : ''}${step < 5 ? '<button type="button" class="btn" id="wnext">Next</button>' : '<button class="btn">Save product</button>'} <button type="button" class="btn ghost" id="cx">Cancel</button></div>`;
        $('#cx').onclick = () => $('#modal').classList.add('hidden');
        if ($('#wback')) $('#wback').onclick = () => { step--; render(); };
        if ($('#wnext')) $('#wnext').onclick = () => { if (validStep()) { step++; render(); } };
        if (step === 1) {
          const wireAdd = (btnId, rowId, inpId, parentId, done) => {
            const b = $('#' + btnId); if (!b) return;
            b.onclick = () => { $('#' + rowId).classList.remove('hidden'); $('#' + inpId).focus(); };
            const inp = $('#' + inpId);
            const add = async () => { const name = inp.value.trim(); if (!name) return; await api('/categories', { method: 'POST', body: { name, parent_id: parentId() } }); meta.categories = (await api('/products/meta')).categories; done(name); render(); };
            $('#' + inpId + 'add').onclick = () => tryit(add);
            inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); tryit(add); } };
          };
          wireAdd('waddcat', 'rowcat', 'newcat', () => null, name => { const c = meta.categories.find(x => x.name === name && !x.parent_id); if (c) { d.topcat = String(c.id); d.subcat = ''; } });
          wireAdd('waddsub', 'rowsub', 'newsub', () => d.topcat || null, name => { const c = meta.categories.find(x => x.name === name && String(x.parent_id) === String(d.topcat)); if (c) d.subcat = String(c.id); });
        }
        if (step === 2) wireImages();
      }
      $('#modal').classList.remove('hidden');
      $('#mf').oninput = e => { const t = e.target, k = t.dataset?.k, ak = t.dataset?.ak;
        if (ak !== undefined && ak !== '') d.attributes[ak] = t.value;
        if (!k) return;
        if (k === 'topcat') { d.topcat = t.value; d.subcat = ''; render(); return; }
        if (k === 'subcat') { d.subcat = t.value; render(); return; }
        d[k] = t.type === 'checkbox' ? t.checked : t.value; };
      $('#mf').onsubmit = e => { e.preventDefault();
        if (step < 5) { if (validStep()) { step++; render(); } return; }
        if (!String(d.name || '').trim() || !leaf()) { toast('Product name and category are required.'); step = 1; render(); return; }
        if (!d.images.length) { toast('Main product picture is required.'); step = 2; render(); return; }
        tryit(async () => {
          const btn = e.target.querySelector('button:not([type="button"])'); if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
          const attributes = {}; for (const [kk, vv] of Object.entries(d.attributes)) if (String(vv || '').trim()) attributes[kk] = String(vv).trim();
          const body = { name: d.name.trim(), category_id: leaf() || null, brand: d.brand, model: d.model, description: d.description, key_features: d.key_features,
            images: d.images, image_url: d.images[0], price: d.price, compare_at_price: d.compare_at_price === '' ? null : d.compare_at_price, stock: d.stock, low_stock_at: d.low_stock_at,
            sku: d.sku, condition: d.condition, attributes, weight: d.weight, dimensions: d.dimensions, shipping_class: d.shipping_class, dispatch_time: d.dispatch_time,
            return_eligible: d.return_eligible, status: d.status };
          await api(copy || !p ? '/products' : '/products/' + p.id, { method: copy || !p ? 'POST' : 'PUT', body });
          $('#modal').classList.add('hidden'); toast('Product saved'); go(view);
        }); };
      render();
      if (matchMedia('(pointer:fine)').matches) $('#mf').querySelector('[data-k="name"]')?.focus();
    };
    const del = p => { $('#mt').textContent = 'Delete product'; $('#mf').innerHTML = `<p>Delete <b>${esc(p.name)}</b>?</p><p class="hint">If it has sales history it will be archived (hidden from customers) instead of permanently deleted. This cannot be undone.</p><button type="button" class="btn red" id="dok">Delete</button> <button type="button" class="btn ghost" id="cx">Cancel</button>`; $('#modal').classList.remove('hidden'); $('#cx').onclick = () => $('#modal').classList.add('hidden'); $('#cx').focus(); $('#dok').onclick = () => tryit(async () => { const r = await api('/products/' + p.id, { method: 'DELETE' }); $('#modal').classList.add('hidden'); toast(r.mode === 'archived' ? 'Archived (has sales history) — hidden from customers' : 'Product deleted'); go(view); }); };
    const draw = async () => {
      const rows = await api('/products?q=' + encodeURIComponent($('#sq').value || ''));
      $('#pt').innerHTML = table(['', 'Name', 'Category', 'Price', 'Stock', 'Avail.', 'Status', ''], rows.map(p => `<tr><td>${p.image_url ? `<img class="th" width="44" height="44" alt="${esc(p.name)}" src="${esc(p.image_url)}">` : '<span class="tag">No picture</span>'}</td><td>${esc(p.name)}${p.brand_name ? `<br><small>${esc(p.brand_name)}</small>` : ''}</td><td>${esc(p.category || '')}</td><td>${kes(p.price)}</td><td>${p.stock}</td><td>${p.available}</td><td><span class="tag">${esc(p.status || (p.active ? 'published' : 'archived'))}</span></td><td><button class="btn sm" data-e="${p.id}">Edit</button> <button class="btn sm ghost" data-s="${p.id}">± Stock</button> <button class="btn sm ghost" data-cp="${p.id}" aria-label="Duplicate ${esc(p.name)}">Duplicate</button> <button class="btn sm red" data-d="${p.id}" aria-label="Delete ${esc(p.name)}">Delete</button></td></tr>`));
      $('#pt').onclick = e => { const id = e.target.dataset.e || e.target.dataset.s || e.target.dataset.d || e.target.dataset.cp; if (!id) return; const p = rows.find(r => r.id == id);
        if (e.target.dataset.cp) tryit(() => productForm(p, true)); else if (e.target.dataset.e) tryit(() => productForm(p)); else if (e.target.dataset.d) del(p); else form('Adjust stock: ' + p.name, [{ k: 'delta', label: 'Change (+/-)', type: 'number', v: 0 }, { k: 'note', label: 'Reason', v: '' }], b => api(`/products/${id}/stock`, { method: 'POST', body: b })); };
    };
    v.innerHTML = `<div class="bar"><input id="sq" inputmode="search" aria-label="Search products" placeholder="Search products"><button class="btn" id="np">+ Product</button><button class="btn ghost" id="nc">+ Category</button></div><div id="pt"></div>`;
    $('#sq').oninput = () => tryit(draw); $('#np').onclick = () => tryit(() => productForm()); $('#nc').onclick = () => form('New category', [{ k: 'name', label: 'Name', v: '' }, { k: 'parent_id', label: 'Parent category (blank = top-level)', type: 'select', v: '', options: [['', '— top-level —'], ...cats.filter(c => !c.parent_id).map(c => [c.id, c.name])] }], b => api('/categories', { method: 'POST', body: b })); await draw();
  },
  async Orders(v) {
    v.innerHTML = `<div class="bar"><select id="sf"><option value="">All statuses</option>${['awaiting_payment', 'paid', 'shipped', 'delivered', 'review', 'expired', 'failed', 'cancelled', 'refunded'].map(s => `<option>${s}</option>`).join('')}</select></div><div id="ot"></div>`;
    const draw = async () => {
      const rows = await api('/orders?status=' + $('#sf').value), nxt = { paid: ['shipped'], shipped: ['delivered'], review: ['refunded'], awaiting_payment: ['cancelled'] };
      $('#ot').innerHTML = table(['#', 'When', 'Customer', 'Items', 'Total', 'Address', 'Status', 'Action'], rows.map(o => `<tr><td>${o.id}</td><td>${dt(o.created_at)}</td><td>${esc(o.customer || o.wa_phone)}<br><small>${esc(o.wa_phone)}</small></td><td class="w">${esc(o.items)}</td><td>${kes(o.total)}</td><td class="w">${esc(o.address)}</td><td>${tag(o.status)}</td><td>${(nxt[o.status] || []).map(s => `<button class="btn sm" data-o="${o.id}" data-s="${s}">${s}</button>`).join(' ')}</td></tr>`));
      $('#ot').onclick = e => { const { o, s } = e.target.dataset; if (!o) return; form(`Order #${o} → ${s}`, [{ k: 'note', label: 'Message to customer (optional, e.g. rider name/phone, tracking)', type: 'textarea', v: '' }], b => api(`/orders/${o}/status`, { method: 'PUT', body: { status: s, note: b.note } })); };
    };
    $('#sf').onchange = () => tryit(draw); await draw();
  },
  async Payments(v) { v.innerHTML = table(['#', 'Order', 'When', 'Phone', 'Amount', 'M-Pesa receipt', 'Status'], (await api('/payments')).map(p => `<tr><td>${p.id}</td><td>${p.order_id}</td><td>${dt(p.created_at)}</td><td>${esc(p.phone)}</td><td>${kes(p.amount)}</td><td>${esc(p.mpesa_receipt || '')}</td><td>${tag(p.status)}</td></tr>`)); },
  async Customers(v) { v.innerHTML = table(['Name', 'Phone', 'Address', 'Orders', 'Spent', 'Joined'], (await api('/customers')).map(c => `<tr><td>${esc(c.name || '')}</td><td>${esc(c.phone)}</td><td class="w">${esc(c.address || '')}</td><td>${c.orders}</td><td>${kes(c.spent)}</td><td>${dt(c.created_at)}</td></tr>`)); },
  async Inventory(v) { v.innerHTML = table(['When', 'Product', 'Type', 'Qty', 'Order', 'Note'], (await api('/stock-movements')).map(m => `<tr><td>${dt(m.created_at)}</td><td>${esc(m.name)}</td><td>${tag(m.kind)}</td><td>${m.qty}</td><td>${m.order_id || ''}</td><td>${esc(m.note || '')}</td></tr>`)); },
  async Chats(v) {
    v.innerHTML = `<div class="chat"><div class="card list" id="cl"></div><div class="card pane"><div id="ch" class="msgs"></div><div id="cc"></div></div></div>`; let cur;
    const who = (src, dir) => dir === 'in' || src === 'customer' ? 'Customer' : ({ ai: 'AI agent', human: 'Staff', system: 'System', openwa: 'OpenWA' })[src] || 'Shop';
    const list = async () => { const r = await api('/conversations'); $('#cl').innerHTML = r.map(c => `<button type="button" class="conv" data-i="${c.id}"><b>${esc(c.name || c.phone)}</b> ${c.human_handoff ? '<span class="tag pending">Human</span>' : '<span class="tag ai">AI</span>'}<br><span class="tag">${esc(who(c.last_source, c.last_dir))}</span> <small>${esc((c.last || '').slice(0, 50))}</small></button>`).join(''); window._cv = r; };
    const open = async id => { cur = id; const m = await api('/conversations/' + id), c = window._cv.find(x => x.id == id), box = $('#ch'); box.innerHTML = m.map(x => `<div class="m ${x.direction}"><small class="who">${esc(who(x.source, x.direction))}</small>${esc(x.body)}</div>`).join(''); box.scrollTop = 1e9;
      $('#cc').innerHTML = `<div class="bar" style="margin-top:8px"><input id="mi" placeholder="Reply as human…"><button class="btn" id="ms">Send</button><button class="btn ghost" id="mh">${c?.human_handoff ? 'Give back to AI' : 'Take over'}</button></div>`;
      $('#ms').onclick = () => tryit(async () => { await api(`/conversations/${id}/send`, { method: 'POST', body: { body: $('#mi').value } }); await open(id); });
      $('#mh').onclick = () => tryit(async () => { await api(`/conversations/${id}/handoff`, { method: 'POST', body: { on: !c.human_handoff } }); await list(); await open(id); }); };
    $('#cl').onclick = e => { const d = e.target.closest('[data-i]'); if (d) tryit(() => open(d.dataset.i)); };
    await list(); timer = setInterval(() => tryit(async () => { await list(); if (cur && !document.activeElement?.id?.startsWith('mi')) await open(cur); }), 8000);
  },
  async Staff(v) {
    const rows = await api('/staff'); v.innerHTML = `<div class="bar"><button class="btn" id="ns">+ Staff</button></div>` + table(['Name', 'Email', 'Role', 'Active', ''], rows.map(s => `<tr><td>${esc(s.name)}</td><td>${esc(s.email)}</td><td>${esc(s.role)}</td><td>${s.active ? '✓' : '—'}</td><td>${s.id === me.id ? '' : `<button class="btn sm ghost" data-t="${s.id}" data-a="${s.active}">${s.active ? 'Disable' : 'Enable'}</button>`}</td></tr>`));
    $('#ns').onclick = () => form('New staff', [{ k: 'name', label: 'Name', v: '' }, { k: 'email', label: 'Email', type: 'email', v: '' }, { k: 'password', label: 'Password (10+ chars)', type: 'password', v: '' }, { k: 'role', label: 'Role', type: 'select', v: 'staff', options: [['staff', 'Staff (orders, chats)'], ['manager', 'Manager (+products, stock, payments)'], ['admin', 'Admin (everything)']] }], b => api('/staff', { method: 'POST', body: b }));
    v.onclick = e => { const t = e.target.dataset.t; if (t) tryit(async () => { await api('/staff/' + t, { method: 'PUT', body: { active: e.target.dataset.a !== 'true' } }); go('Staff'); }); };
  },
  async Settings(v) {
    const s = await api('/settings'); v.innerHTML = `<form class="card" id="sf2" style="max-width:640px"><label>Business name</label><input name="business_name" value="${esc(s.business_name)}"><label>AI replies</label><select name="ai_enabled"><option value="true" ${s.ai_enabled === 'true' ? 'selected' : ''}>On</option><option value="false" ${s.ai_enabled !== 'true' ? 'selected' : ''}>Off (humans only)</option></select><label>OpenAI model</label><input name="ai_model" value="${esc(s.ai_model)}"><label>Extra AI instructions (tone, policies, delivery areas…)</label><textarea name="ai_prompt" rows="6">${esc(s.ai_prompt)}</textarea><label>Delivery fee (KES)</label><input name="delivery_fee" type="number" value="${esc(s.delivery_fee)}"><label>Terms URL</label><input name="terms_url" value="${esc(s.terms_url)}"><button class="btn">Save settings</button></form>`;
    $('#sf2').onsubmit = e => { e.preventDefault(); tryit(async () => { await api('/settings', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('Saved'); }); };
  },
  async Soul(v) {
    const s = await api('/soul');
    v.innerHTML = `<form class="card" id="soulf"><h2>Agent Soul (SOUL.md)</h2><p class="hint">This file defines the AI agent's persona, formal tone and emoji policy. Saving applies immediately (hot-reloaded) — no restart needed.</p><textarea id="souled" class="soul-ed" rows="24" spellcheck="false" aria-label="SOUL.md content">${esc(s.content)}</textarea><p class="hint" id="souln">${s.content.length} chars</p><button class="btn">Save soul</button></form>`;
    const ta = $('#souled');
    ta.oninput = () => $('#souln').textContent = ta.value.length + ' chars';
    $('#soulf').onsubmit = e => { e.preventDefault(); tryit(async () => { const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Saving…'; try { await api('/soul', { method: 'PUT', body: { content: ta.value } }); toast('Soul saved — agent updated'); } finally { btn.disabled = false; btn.textContent = 'Save soul'; } }); };
  },
  async Audit(v) { v.innerHTML = table(['When', 'Who', 'Action', 'Detail'], (await api('/audit')).map(a => `<tr><td>${dt(a.created_at)}</td><td>${esc(a.staff || '')}</td><td>${esc(a.action)}</td><td class="w">${esc(JSON.stringify(a.detail))}</td></tr>`)); }
};
const menu = { staff: ['Overview', 'Orders', 'Customers', 'Chats'], manager: ['Products', 'Inventory', 'Payments'], admin: ['Staff', 'Settings', 'Soul', 'Audit'] };
const RANK = { staff: 1, manager: 2, admin: 3 };
async function go(p) { view = p; const seq = ++navSeq; clearInterval(timer); $('#title').textContent = p; try { history.replaceState(null, '', '#' + p); } catch {} $('#side').classList.remove('open'); $('#scrim').classList.add('hidden'); const _v = $('#view'); _v.classList.remove('pagein'); void _v.offsetWidth; _v.classList.add('pagein'); _v.innerHTML = '<div class="grid" aria-hidden="true"><div class="card skel" style="height:100px"></div><div class="card skel" style="height:100px"></div><div class="card skel" style="height:100px"></div></div><div class="card skel" style="height:280px" aria-hidden="true"></div>'; document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.textContent === p)); document.querySelectorAll('#mnav a[data-p]').forEach(a => a.classList.toggle('on', a.dataset.p === p)); $('#view').onclick = null; try { await pages[p]($('#view')); if (seq !== navSeq) return go(view); } catch (e) { $('#view').innerHTML = `<div class="card"><h2>${esc(p)} unavailable</h2><p class="hint">${esc(e.message || 'Something went wrong.')}</p><button class="btn" id="retry">Retry</button></div>`; $('#retry').onclick = () => go(p); } }
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
function boot(u) {
  me = u; $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); $('#who').textContent = u.name + ' · ' + u.role[0].toUpperCase() + u.role.slice(1);
  const items = Object.entries(menu).filter(([r]) => RANK[u.role] >= RANK[r]).flatMap(([, v]) => v);
  $('#nav').innerHTML = items.map(i => `<a href="#" tabindex="0">${ICONS[i] || ''}${i}</a>`).join(''); $('#nav').onclick = e => { if (e.target.tagName === 'A') { e.preventDefault(); go(e.target.textContent.trim()); } }; $('#nav').onkeydown = e => { if (e.target.tagName === 'A' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(e.target.textContent.trim()); } }; $('#mnav').innerHTML = [['Overview', 'Overview'], ['Orders', 'Orders'], RANK[me.role] >= 2 ? ['Products', 'Products'] : ['Customers', 'Customers'], ['Chats', 'Chats']].map(x => `<a href="#" data-p="${x[0]}">${ICONS[x[0]] || ''}${x[1]}</a>`).join('') + `<a href="#" id="mmore">${ICONS.More}More</a>`; $('#mnav').onclick = e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); if (a.id === 'mmore') { const o = $('#side').classList.toggle('open'); $('#scrim').classList.toggle('hidden', !o); } else go(a.dataset.p); }; { const _h = decodeURIComponent(location.hash.slice(1)); go(items.includes(_h) ? _h : 'Overview'); }
}
$('#lf').onsubmit = async e => { e.preventDefault(); try { boot(await api('/auth/login', { method: 'POST', body: { email: $('#le').value, password: $('#lp').value } })); } catch (x) { $('#lerr').textContent = x.message; } };
$('#out').onclick = async () => { await api('/auth/logout', { method: 'POST' }); try { history.replaceState(null, '', location.pathname); } catch {} showLogin(); };
$('#burger').onclick = () => { const o = $('#side').classList.toggle('open'); $('#scrim').classList.toggle('hidden', !o); };
$('#scrim').onclick = () => { $('#side').classList.remove('open'); $('#scrim').classList.add('hidden'); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) $('#modal').classList.add('hidden'); });
$('#mclose').onclick = () => $('#modal').classList.add('hidden');
$('#pweye').onclick = () => { const i = $('#lp'), show = i.type === 'password'; i.type = show ? 'text' : 'password'; $('#pweye').setAttribute('aria-label', show ? 'Hide password' : 'Show password'); };
api('/auth/me').then(boot).catch(showLogin);

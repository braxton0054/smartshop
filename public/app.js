const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kes = n => 'KES ' + Number(n || 0).toLocaleString('en-KE');
const dt = s => new Date(s).toLocaleString('en-KE', { dateStyle: 'short', timeStyle: 'short' });
let me, timer, view;
async function api(p, o = {}) {
  const r = await fetch('/api' + p, { method: o.method || 'GET', headers: o.body ? { 'Content-Type': 'application/json' } : {}, body: o.body ? JSON.stringify(o.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && p !== '/auth/login') { showLogin(); throw new Error('Login required'); }
  if (!r.ok) throw new Error(d.error || 'Error'); return d;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; setTimeout(() => t.style.display = 'none', 3000); }
const tryit = async f => { try { return await f(); } catch (e) { toast(e.message); } };
const tag = s => `<span class="tag ${esc(s)}">${esc(s)}</span>`;
const table = (cols, rows) => `<div class="wrap card"><table><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr>${rows.join('') || `<tr><td colspan="${cols.length}">Nothing yet</td></tr>`}</table></div>`;
function form(title, fields, onSubmit) {
  $('#mt').textContent = title;
  $('#mf').innerHTML = fields.map(f => `<label>${esc(f.label)}</label>` + (f.type === 'textarea' ? `<textarea name="${f.k}" rows="4">${esc(f.v)}</textarea>` : f.type === 'select' ? `<select name="${f.k}">${f.options.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(f.v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>` : f.type === 'image' ? `<input type="hidden" name="${f.k}" value="${esc(f.v)}"><input type="file" accept="image/*" data-up="${f.k}"><img class="prev ${f.v ? '' : 'hidden'}" src="${esc(f.v)}">` : `<input name="${f.k}" type="${f.type || 'text'}" value="${esc(f.v)}" step="any">`)).join('') + '<button class="btn">Save</button> <button type="button" class="btn ghost" id="cx">Cancel</button>';
  $('#modal').classList.remove('hidden'); $('#cx').onclick = () => $('#modal').classList.add('hidden');
  $('#mf').querySelectorAll('[data-up]').forEach(i => i.onchange = () => tryit(async () => {
    const fd = new FormData(); fd.append('file', i.files[0]);
    const r = await fetch('/api/upload', { method: 'POST', body: fd }), d = await r.json(); if (!r.ok) throw new Error(d.error);
    $('#mf').elements[i.dataset.up].value = d.url; const im = i.nextElementSibling; im.src = d.url; im.classList.remove('hidden');
  }));
  $('#mf').onsubmit = e => { e.preventDefault(); tryit(async () => { await onSubmit(Object.fromEntries(new FormData(e.target))); $('#modal').classList.add('hidden'); go(view); }); };
}
const pages = {
  async Overview(v) {
    const s = await api('/stats');
    v.innerHTML = `<div class="grid">${[['Revenue today', kes(s.today.revenue)], ['Orders today', s.today.orders], ['Total revenue', kes(s.all.revenue)], ['To fulfil', s.toFulfil], ['Customers', s.customers]].map(x => `<div class="card stat"><span>${x[0]}</span><b>${esc(x[1])}</b></div>`).join('')}</div>
    <div class="card"><b>Sales (14 days)</b><canvas id="ch"></canvas></div><div class="grid" style="margin-top:14px"><div class="card"><b>Low stock</b>${s.low.map(p => `<p>${esc(p.name)} — <b>${p.available}</b></p>`).join('') || '<p>All good</p>'}</div><div class="card"><b>Top products</b>${s.top.map(p => `<p>${esc(p.name)} — ${p.qty} sold</p>`).join('') || '<p>No sales yet</p>'}</div></div>`;
    const c = $('#ch'), x = c.getContext('2d'), W = c.width = c.clientWidth * 2, H = c.height = 400, mx = Math.max(1, ...s.series.map(d => d.revenue)), bw = W / s.series.length;
    x.fillStyle = '#128c4a'; x.font = '20px sans-serif'; s.series.forEach((d, i) => { const h = d.revenue / mx * (H - 60); x.fillRect(i * bw + 6, H - 30 - h, bw - 12, h); x.fillStyle = '#888'; x.fillText(d.day.slice(0, 2), i * bw + 8, H - 8); x.fillStyle = '#128c4a'; });
  },
  async Products(v) {
    const cats = await api('/categories'), ed = p => form(p ? 'Edit product' : 'New product', [{ k: 'name', label: 'Name', v: p?.name }, { k: 'category_id', label: 'Category', type: 'select', v: p?.category_id || '', options: [['', '— none —'], ...cats.map(c => [c.id, c.name])] }, { k: 'price', label: 'Price (KES)', type: 'number', v: p?.price }, { k: 'stock', label: 'Stock', type: 'number', v: p?.stock ?? 0 }, { k: 'low_stock_at', label: 'Low-stock alert at', type: 'number', v: p?.low_stock_at ?? 5 }, { k: 'description', label: 'Description', type: 'textarea', v: p?.description }, { k: 'image_url', label: 'Image', type: 'image', v: p?.image_url || '' }, ...(p ? [{ k: 'active', label: 'Visible to customers', type: 'select', v: p.active, options: [['true', 'Yes'], ['false', 'No']] }] : [])], b => api(p ? '/products/' + p.id : '/products', { method: p ? 'PUT' : 'POST', body: b }));
    const draw = async () => {
      const rows = await api('/products?q=' + encodeURIComponent($('#sq').value || ''));
      $('#pt').innerHTML = table(['', 'Name', 'Category', 'Price', 'Stock', 'Avail.', 'Active', ''], rows.map(p => `<tr><td>${p.image_url ? `<img class="th" src="${esc(p.image_url)}">` : ''}</td><td>${esc(p.name)}</td><td>${esc(p.category || '')}</td><td>${kes(p.price)}</td><td>${p.stock}</td><td>${p.available}</td><td>${p.active ? '✓' : '—'}</td><td><button class="btn sm" data-e="${p.id}">Edit</button> <button class="btn sm ghost" data-s="${p.id}">± Stock</button></td></tr>`));
      $('#pt').onclick = e => { const id = e.target.dataset.e || e.target.dataset.s; if (!id) return; const p = rows.find(r => r.id == id);
        if (e.target.dataset.e) ed(p); else form('Adjust stock: ' + p.name, [{ k: 'delta', label: 'Change (+/-)', type: 'number', v: 0 }, { k: 'note', label: 'Reason', v: '' }], b => api(`/products/${id}/stock`, { method: 'POST', body: b })); };
    };
    v.innerHTML = `<div class="bar"><input id="sq" placeholder="Search products"><button class="btn" id="np">+ Product</button><button class="btn ghost" id="nc">+ Category</button></div><div id="pt"></div>`;
    $('#sq').oninput = () => tryit(draw); $('#np').onclick = () => ed(); $('#nc').onclick = () => form('New category', [{ k: 'name', label: 'Name', v: '' }], b => api('/categories', { method: 'POST', body: b })); await draw();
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
    const list = async () => { const r = await api('/conversations'); $('#cl').innerHTML = r.map(c => `<div data-i="${c.id}"><b>${esc(c.name || c.phone)}</b> ${c.human_handoff ? '🧑' : '🤖'}<br><small>${esc((c.last || '').slice(0, 50))}</small></div>`).join(''); window._cv = r; };
    const open = async id => { cur = id; const m = await api('/conversations/' + id), c = window._cv.find(x => x.id == id), box = $('#ch'); box.innerHTML = m.map(x => `<div class="m ${x.direction}">${esc(x.body)}</div>`).join(''); box.scrollTop = 1e9;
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
  async Audit(v) { v.innerHTML = table(['When', 'Who', 'Action', 'Detail'], (await api('/audit')).map(a => `<tr><td>${dt(a.created_at)}</td><td>${esc(a.staff || '')}</td><td>${esc(a.action)}</td><td class="w">${esc(JSON.stringify(a.detail))}</td></tr>`)); }
};
const menu = { staff: ['Overview', 'Orders', 'Customers', 'Chats'], manager: ['Products', 'Inventory', 'Payments'], admin: ['Staff', 'Settings', 'Audit'] };
const RANK = { staff: 1, manager: 2, admin: 3 };
async function go(p) { view = p; clearInterval(timer); $('#title').textContent = p; $('#side').classList.remove('open'); document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.textContent === p)); $('#view').onclick = null; await tryit(() => pages[p]($('#view'))); }
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
function boot(u) {
  me = u; $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); $('#who').textContent = u.name + ' · ' + u.role;
  const items = Object.entries(menu).filter(([r]) => RANK[u.role] >= RANK[r]).flatMap(([, v]) => v);
  $('#nav').innerHTML = items.map(i => `<a>${i}</a>`).join(''); $('#nav').onclick = e => e.target.tagName === 'A' && go(e.target.textContent); go('Overview');
}
$('#lf').onsubmit = async e => { e.preventDefault(); try { boot(await api('/auth/login', { method: 'POST', body: { email: $('#le').value, password: $('#lp').value } })); } catch (x) { $('#lerr').textContent = x.message; } };
$('#out').onclick = async () => { await api('/auth/logout', { method: 'POST' }); showLogin(); };
$('#burger').onclick = () => $('#side').classList.toggle('open');
api('/auth/me').then(boot).catch(showLogin);

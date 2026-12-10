const router = require('express').Router();
const jwt = require('jsonwebtoken'), bcrypt = require('bcryptjs'), multer = require('multer'), crypto = require('crypto');
const { S3Client, PutObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const { q, tx } = require('../db');
const { audit, httpError, bus, normPhone, bustSettings } = require('../util');
const rate = require('express-rate-limit');
const orders = require('../orders');
const wa = require('../whatsapp');
const ai = require('../ai');
const fs = require('fs'), path = require('path');
const SOUL_PATH = path.join(__dirname, '../../SOUL.md');
const h = fn => (req, res, next) => fn(req, res).catch(next);
const RANK = { staff: 1, manager: 2, admin: 3 };
const need = role => (req, res, next) => RANK[req.user.role] >= RANK[role] ? next() : next(httpError(403, 'Not allowed'));
const auth = (req, res, next) => { try { req.user = jwt.verify(req.cookies.tok, process.env.JWT_SECRET); next(); } catch { next(httpError(401, 'Login required')); } };

// ---- auth
router.post('/auth/login', h(async (req, res) => {
  const s = (await q('select * from staff where email=lower($1) and active', [req.body.email || ''])).rows[0];
  if (!s || !(await bcrypt.compare(req.body.password || '', s.password_hash))) throw httpError(401, 'Wrong email or password');
  const tok = jwt.sign({ id: s.id, role: s.role, name: s.name }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.cookie('tok', tok, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 12 * 3600e3 });
  audit(s.id, 'login'); res.json({ name: s.name, role: s.role });
}));
router.post('/auth/logout', (req, res) => { res.clearCookie('tok'); res.json({ ok: true }); });
// ---- public storefront (no auth): published products + shop meta for the home page
router.get('/public/products', h(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json((await q(`select p.id,p.name,p.price,p.compare_at_price,p.image_url,p.condition,p.model,p.stock-p.reserved available,b.name brand,c.name category,(select coalesce(jsonb_agg(url order by position),'[]'::jsonb) from product_images pi where pi.product_id=p.id) images,(select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) from product_attributes pa where pa.product_id=p.id) attributes from products p left join categories c on c.id=p.category_id left join brands b on b.id=p.brand_id where p.active and p.status='published' order by p.id desc limit 300`)).rows);
}));
router.get('/public/meta', h(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  const rows = (await q(`select key,value from settings where key in ('business_name','support_phone','delivery_fee')`)).rows;
  const get = k => rows.find(r => r.key === k)?.value || '';
  let phone = get('support_phone');
  if (!phone) { try { phone = await wa.sessionPhone(); } catch {} }
  res.json({ business_name: get('business_name') || 'SmartShop', support_phone: phone, delivery_fee: get('delivery_fee') || '0' });
}));
// Web order form (storefront): validates server-side (price/stock from DB, never the client),
// upserts the customer by phone, then reuses the same checkout/STK flow as the WhatsApp agent.
router.post('/public/order', rate({ windowMs: 3600000, max: 10 }), h(async (req, res) => {
  const b = req.body || {};
  const p = (await q(`select id,name,price,stock-reserved available from products where id=$1 and active and status='published'`, [parseInt(b.product_id, 10)])).rows[0];
  if (!p) throw httpError(404, 'Product not found');
  const qty = parseInt(b.qty, 10) || 1;
  if (!(qty >= 1) || qty > 50) throw httpError(400, 'Invalid quantity');
  if (qty > p.available) throw httpError(400, `Only ${p.available} available`);
  const phone = normPhone(b.phone); if (!phone) throw httpError(400, 'Invalid M-Pesa phone number (use 07XXXXXXXX)');
  const email = String(b.email || '').trim().slice(0, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Invalid email for the invoice');
  const address = String(b.address || '').trim(); if (address.length < 5) throw httpError(400, 'Delivery address is too short');
  const name = String(b.name || '').trim().slice(0, 120) || 'Customer';
  const cust = (await q(`insert into customers(phone,name,address,last_seen_at) values($1,$2,$3,now()) on conflict(phone) do update set name=coalesce(excluded.name,customers.name),address=excluded.address,last_seen_at=now() returning id`, [phone, name, address.slice(0, 300)])).rows[0];
  await q(`insert into cart_items(customer_id,product_id,qty) values($1,$2,$3) on conflict(customer_id,product_id) do update set qty=$3`, [cust.id, p.id, qty]);
  let order;
  try { order = await orders.checkout({ customerId: cust.id, phone, address: address.slice(0, 300), name, email: email || null }); }
  catch (e) { throw httpError(400, e.message); }
  res.json({ ok: true, order_id: order.id, total: order.total, phone, email: email || null, message: `STK push sent to ${phone}. Enter your M-Pesa PIN to pay.${email ? ` Invoice will be emailed to ${email}.` : ''}` });
}));
router.use(auth);
router.get('/auth/me', (req, res) => res.json(req.user));

// ---- stats
router.get('/stats', h(async (req, res) => {
  const paid = `status in('paid','shipped','delivered')`, d = `(created_at at time zone 'Africa/Nairobi')::date`;
  const one = async s => (await q(s)).rows[0];
  // Independent aggregates run in parallel (was 7 sequential round-trips ≈ 5s on this DB link).
  const [today, all, pending, customers, low, series, top] = await Promise.all([
    one(`select coalesce(sum(total),0) revenue,count(*) orders from orders where ${paid} and ${d}=(now() at time zone 'Africa/Nairobi')::date`),
    one(`select coalesce(sum(total),0) revenue,count(*) orders from orders where ${paid}`),
    q(`select count(*) n from orders where status in('paid','review')`).then(r => r.rows[0].n),
    q(`select count(*) n from customers`).then(r => r.rows[0].n),
    q(`select id,name,stock-reserved available from products where active and stock-reserved<=low_stock_at order by 3 limit 10`).then(r => r.rows),
    q(`select to_char(g,'DD Mon') "day",coalesce(sum(o.total),0) revenue from generate_series((now() at time zone 'Africa/Nairobi')::date-13,(now() at time zone 'Africa/Nairobi')::date,'1 day') g left join orders o on (o.created_at at time zone 'Africa/Nairobi')::date=g::date and o.${paid} group by g order by g`).then(r => r.rows),
    q(`select oi.name,sum(oi.qty) qty from order_items oi join orders o on o.id=oi.order_id where o.${paid} group by oi.name order by 2 desc limit 5`).then(r => r.rows),
  ]);
  res.json({ today, all, toFulfil: pending, customers, low, series, top });
}));

// ---- categories & products
router.get('/categories', h(async (req, res) => res.json((await q('select * from categories order by name')).rows)));
router.post('/categories', need('manager'), h(async (req, res) => {
  const n = String(req.body.name || '').trim(); if (!n) throw httpError(400, 'Name required');
  const pid = (req.body.parent_id === '' || req.body.parent_id == null) ? null : parseInt(req.body.parent_id, 10);
  if (pid !== null) { const p = (await q('select parent_id from categories where id=$1', [pid])).rows[0]; if (!p) throw httpError(400, 'Parent category not found'); if (p.parent_id) throw httpError(400, 'A subcategory cannot have children (two levels max)'); }
  await q('insert into categories(name,parent_id) values($1,$2) on conflict(name) do nothing', [n, pid]); audit(req.user.id, 'category_add', { n, parent_id: pid }); res.json({ ok: true });
}));
router.delete('/categories/:id', need('manager'), h(async (req, res) => { await q('delete from categories where id=$1', [req.params.id]); res.json({ ok: true }); }));

router.get('/products', h(async (req, res) => res.json((await q(`select p.*,b.name brand_name,p.stock-p.reserved available,c.name category,(select coalesce(jsonb_agg(url order by position),'[]'::jsonb) from product_images pi where pi.product_id=p.id) images,(select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) from product_attributes pa where pa.product_id=p.id) attributes from products p left join categories c on c.id=p.category_id left join brands b on b.id=p.brand_id where ($1='' or p.name ilike '%'||$1||'%') order by p.active desc,p.id desc limit 300`, [req.query.q || ''])).rows)));
const pf = b => {
  const name = String(b.name || '').trim(), price = Number(b.price), stock = parseInt(b.stock, 10);
  if (!name || !(price >= 0) || !(stock >= 0)) throw httpError(400, 'Name, price and stock are required');
  const pub = (process.env.S3_PUBLIC_BASE || '').replace(/\/$/, '');
  const imgs = [...new Set((Array.isArray(b.images) && b.images.length ? b.images : [b.image_url]).map(x => String(x || '').trim()).filter(Boolean))];
  if (imgs.length > 6) throw httpError(400, 'Up to 6 product images allowed');
  if (!imgs.length || imgs.some(u => u.length > 2048 || !(pub ? u.startsWith(pub + '/') : /^https:\/\//i.test(u)))) throw httpError(400, 'Product picture must be stored in Contabo — upload a photo or pick one from the library');
  const compare = (b.compare_at_price === '' || b.compare_at_price == null) ? null : Number(b.compare_at_price);
  if (compare !== null && !(compare >= price)) throw httpError(400, 'Regular (was) price must be at least the selling price');
  const condition = b.condition || 'new';
  if (!['new', 'used', 'refurbished'].includes(condition)) throw httpError(400, 'Condition must be New, Used or Refurbished');
  let status = null;
  if (b.status !== undefined && b.status !== null && b.status !== '') { if (!['draft', 'pending', 'published', 'archived'].includes(b.status)) throw httpError(400, 'Invalid status'); status = b.status; }
  const attributes = {};
  for (const [k, val] of Object.entries(b.attributes || {})) { const kk = String(k).trim().slice(0, 80), vv = String(val ?? '').trim().slice(0, 500); if (kk && vv) attributes[kk] = vv; }
  if (Object.keys(attributes).length > 40) throw httpError(400, 'Too many specifications');
  const catId = (b.category_id === '' || b.category_id == null) ? null : parseInt(b.category_id, 10);
  if (catId !== null && !(catId > 0)) throw httpError(400, 'Invalid category');
  return {
    name, description: String(b.description || '').slice(0, 2000), key_features: String(b.key_features || '').slice(0, 2000),
    price, compare_at_price: compare, image_url: imgs[0], images: imgs, stock, category_id: catId,
    low_stock_at: parseInt(b.low_stock_at, 10) || 5, brand: String(b.brand || '').trim().slice(0, 120),
    model: String(b.model || '').trim().slice(0, 120), sku: String(b.sku || '').trim().slice(0, 80), condition,
    weight: String(b.weight || '').trim().slice(0, 80), dimensions: String(b.dimensions || '').trim().slice(0, 120),
    shipping_class: String(b.shipping_class || '').trim().slice(0, 80), dispatch_time: String(b.dispatch_time || '').trim().slice(0, 80),
    return_eligible: !(b.return_eligible === false || b.return_eligible === 'false'), status, attributes,
  };
};
async function brandId(name) { name = String(name || '').trim(); if (!name) return null; return (await q('insert into brands(name) values($1) on conflict(name) do update set name=excluded.name returning id', [name])).rows[0].id; }
async function checkCategory(catId) { if (catId && !(await q('select 1 from categories where id=$1', [catId])).rows[0]) throw httpError(400, 'Category not found'); }
async function syncProduct(c, id, v) {
  await c.query('delete from product_images where product_id=$1', [id]);
  for (let i = 0; i < v.images.length; i++) await c.query('insert into product_images(product_id,url,position) values($1,$2,$3)', [id, v.images[i], i]);
  await c.query('delete from product_attributes where product_id=$1', [id]);
  for (const [k, val] of Object.entries(v.attributes)) await c.query('insert into product_attributes(product_id,key,value) values($1,$2,$3)', [id, k, val]);
}
const P_COLS = [`name`, `description`, `key_features`, `price`, `compare_at_price`, `image_url`, `stock`, `category_id`, `low_stock_at`, `brand_id`, `model`, `sku`, `condition`, `weight`, `dimensions`, `shipping_class`, `dispatch_time`, `return_eligible`, `status`, `active`];
const pVals = v => [v.name, v.description, v.key_features, v.price, v.compare_at_price, v.image_url, v.stock, v.category_id, v.low_stock_at, v.brand_id, v.model, v.sku, v.condition, v.weight, v.dimensions, v.shipping_class, v.dispatch_time, v.return_eligible, v.status, v.status === 'published'];

// Dynamic per-category specification templates (seeded into category_attributes by category name).
const ATTR_TEMPLATES = {
  smartphones: [['RAM', 'select', ['4 GB', '6 GB', '8 GB', '12 GB', '16 GB']], ['Storage', 'select', ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB']], ['Screen size', 'text', []], ['Battery capacity', 'text', []], ['Operating system', 'text', []], ['Camera', 'text', []], ['Network', 'select', ['3G', '4G', '5G']]],
  clothing: [['Gender', 'select', ['Men', 'Women', 'Unisex', 'Kids']], ['Size', 'select', ['XS', 'S', 'M', 'L', 'XL', 'XXL']], ['Colour', 'text', []], ['Fabric', 'text', []], ['Material', 'text', []], ['Fit type', 'select', ['Slim', 'Regular', 'Relaxed', 'Oversized']]],
  fashion: [['Gender', 'select', ['Men', 'Women', 'Unisex', 'Kids']], ['Size', 'select', ['XS', 'S', 'M', 'L', 'XL', 'XXL']], ['Colour', 'text', []], ['Fabric', 'text', []], ['Material', 'text', []], ['Fit type', 'select', ['Slim', 'Regular', 'Relaxed', 'Oversized']]],
  electronics: [['Colour', 'text', []], ['Warranty', 'text', []]],
};
const ensureAttrTemplates = async () => {
  for (const c of (await q('select id,name from categories')).rows) {
    const tpls = ATTR_TEMPLATES[String(c.name || '').trim().toLowerCase()]; if (!tpls) continue;
    if ((await q('select count(*)::int n from category_attributes where category_id=$1', [c.id])).rows[0].n) continue;
    for (let i = 0; i < tpls.length; i++) await q('insert into category_attributes(category_id,key,label,type,options,sort) values($1,$2,$3,$4,$5,$6) on conflict(category_id,key) do nothing', [c.id, tpls[i][0], tpls[i][0], tpls[i][1], JSON.stringify(tpls[i][2]), i]);
  }
};
router.get('/products/meta', need('manager'), h(async (req, res) => {
  await ensureAttrTemplates();
  const categories = (await q('select id,name,parent_id from categories order by parent_id nulls first,name')).rows;
  const brands = (await q('select id,name from brands order by name')).rows;
  const attributeDefs = {};
  for (const r of (await q('select category_id,key,label,type,options,required,sort from category_attributes order by category_id,sort,key')).rows) (attributeDefs[r.category_id] ||= []).push(r);
  res.json({ categories, brands, attributeDefs });
}));
router.post('/products', need('manager'), h(async (req, res) => {
  const v = pf(req.body); await checkCategory(v.category_id); v.brand_id = await brandId(v.brand); if (!v.status) v.status = 'published';
  const r = await tx(async c => {
    const row = (await c.query(`insert into products(${P_COLS.join(',')}) values(${pVals(v).map((_, i) => '$' + (i + 1)).join(',')}) returning id`, pVals(v))).rows[0];
    await syncProduct(c, row.id, v);
    await c.query(`insert into stock_movements(product_id,kind,qty,staff_id,note) values($1,'initial',$2,$3,'created')`, [row.id, v.stock, req.user.id]);
    return row;
  });
  audit(req.user.id, 'product_add', { id: r.id }); res.json(r);
}));
router.put('/products/:id', need('manager'), h(async (req, res) => {
  const v = pf(req.body); await checkCategory(v.category_id); v.brand_id = await brandId(v.brand);
  const old = (await q('select stock,status from products where id=$1', [req.params.id])).rows[0]; if (!old) throw httpError(404, 'Not found');
  if (!v.status) v.status = old.status || 'published';
  try {
    await tx(async c => {
      await c.query(`update products set ${P_COLS.map((col, i) => `${col}=$${i + 1}`).join(',')} where id=$${pVals(v).length + 1}`, [...pVals(v), req.params.id]);
      await syncProduct(c, req.params.id, v);
    });
  } catch (e) { if (e.code === '23514') throw httpError(400, 'Stock cannot be below reserved units'); throw e; }
  if (old.stock !== v.stock) await q(`insert into stock_movements(product_id,kind,qty,staff_id,note) values($1,'adjust',$2,$3,'edit')`, [req.params.id, v.stock - old.stock, req.user.id]);
  audit(req.user.id, 'product_edit', { id: req.params.id }); res.json({ ok: true });
}));
// Safe delete: products with sales history or reserved stock are archived (active=false, hidden
// from customers, history intact); others are removed with their cart/stock rows in one transaction.
router.delete('/products/:id', need('manager'), h(async (req, res) => {
  const id = parseInt(req.params.id, 10); if (!(id > 0)) throw httpError(400, 'Invalid product id');
  const p = (await q('select id,name,reserved from products where id=$1', [id])).rows[0]; if (!p) throw httpError(404, 'Product not found');
  const sales = (await q('select count(*)::int n from order_items where product_id=$1', [id])).rows[0].n;
  if (sales > 0 || p.reserved > 0) { await q(`update products set active=false,status='archived' where id=$1`, [id]); audit(req.user.id, 'product_delete_archived', { id }); return res.json({ ok: true, mode: 'archived' }); }
  await tx(async c => { await c.query('delete from stock_movements where product_id=$1', [id]); await c.query('delete from cart_items where product_id=$1', [id]); await c.query('delete from products where id=$1', [id]); });
  audit(req.user.id, 'product_delete', { id }); res.json({ ok: true, mode: 'deleted' });
}));
router.post('/products/:id/stock', need('manager'), h(async (req, res) => {
  const d = parseInt(req.body.delta, 10); if (!d) throw httpError(400, 'delta required');
  try { await q('update products set stock=stock+$2 where id=$1', [req.params.id, d]); } catch (e) { throw httpError(400, 'Stock cannot go below reserved units'); }
  await q(`insert into stock_movements(product_id,kind,qty,staff_id,note) values($1,'adjust',$2,$3,$4)`, [req.params.id, d, req.user.id, req.body.note || null]);
  res.json({ ok: true });
}));
router.get('/stock-movements', need('manager'), h(async (req, res) => res.json((await q(`select m.*,p.name from stock_movements m join products p on p.id=m.product_id order by m.id desc limit 200`)).rows)));

// ---- orders, payments, customers
router.get('/orders', h(async (req, res) => res.json((await q(`select o.*,c.phone wa_phone,c.name customer,(select string_agg(qty||'x '||name,', ') from order_items where order_id=o.id) items from orders o join customers c on c.id=o.customer_id where ($1='' or o.status=$1) order by o.id desc limit 200`, [req.query.status || ''])).rows)));
router.put('/orders/:id/status', h(async (req, res) => {
  const { status, note } = req.body, id = +req.params.id;
  const o = (await q('select status from orders where id=$1', [id])).rows[0]; if (!o) throw httpError(404, 'Not found');
  const ok = { paid: ['shipped'], shipped: ['delivered'], review: ['refunded', 'shipped'], awaiting_payment: ['cancelled'] }[o.status] || [];
  if (!ok.includes(status)) throw httpError(400, `Cannot move ${o.status} -> ${status}`);
  if (status === 'cancelled') await orders.release(id, 'cancelled');
  else await q('update orders set status=$2,delivery_note=coalesce($3,delivery_note),updated_at=now() where id=$1', [id, status, note || null]);
  audit(req.user.id, 'order_status', { id, status }); bus.emit('order:update', { orderId: id, status, note });
  res.json({ ok: true });
}));
router.get('/payments', need('manager'), h(async (req, res) => res.json((await q(`select p.id,p.order_id,p.amount,p.phone,p.status,p.mpesa_receipt,p.created_at from payments p order by p.id desc limit 200`)).rows)));
router.get('/customers', h(async (req, res) => res.json((await q(`select c.id,c.phone,c.name,c.address,c.human_handoff,c.created_at,(select count(*) from orders where customer_id=c.id and status in('paid','shipped','delivered')) orders,(select coalesce(sum(total),0) from orders where customer_id=c.id and status in('paid','shipped','delivered')) spent from customers c order by c.id desc limit 300`)).rows)));

// ---- WhatsApp conversations
router.get('/conversations', h(async (req, res) => res.json((await q(`select c.id,c.phone,c.name,c.human_handoff,m.body last,m.source last_source,m.direction last_dir,m.created_at from customers c join lateral(select body,source,direction,created_at from messages where customer_id=c.id order by id desc limit 1) m on true order by m.created_at desc limit 100`)).rows)));
router.get('/conversations/:id', h(async (req, res) => res.json((await q('select direction,body,source,created_at from messages where customer_id=$1 order by id desc limit 100', [req.params.id])).rows.reverse())));
router.post('/conversations/:id/send', h(async (req, res) => {
  const c = (await q('select phone from customers where id=$1', [req.params.id])).rows[0]; const body = String(req.body.body || '').trim();
  if (!c || !body) throw httpError(400, 'Invalid'); await wa.send(c.phone, body, +req.params.id); res.json({ ok: true });
}));
router.post('/conversations/:id/handoff', h(async (req, res) => { await q('update customers set human_handoff=$2 where id=$1', [req.params.id, !!req.body.on]); res.json({ ok: true }); }));

// ---- staff, settings, audit
router.get('/staff', need('admin'), h(async (req, res) => res.json((await q('select id,name,email,role,active from staff order by id')).rows)));
router.post('/staff', need('admin'), h(async (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || (password || '').length < 10 || !RANK[role]) throw httpError(400, 'Name, email, role and a 10+ char password required');
  await q('insert into staff(name,email,password_hash,role) values($1,lower($2),$3,$4)', [name, email, await bcrypt.hash(password, 12), role]);
  audit(req.user.id, 'staff_add', { email, role }); res.json({ ok: true });
}));
router.put('/staff/:id', need('admin'), h(async (req, res) => {
  if (+req.params.id === req.user.id) throw httpError(400, "You can't edit yourself here");
  await q('update staff set active=$2,role=coalesce($3,role) where id=$1', [req.params.id, !!req.body.active, RANK[req.body.role] ? req.body.role : null]); res.json({ ok: true });
}));
const KEYS = ['business_name', 'ai_enabled', 'ai_model', 'ai_prompt', 'delivery_fee', 'terms_url', 'support_phone'];
router.get('/settings', need('admin'), h(async (req, res) => res.json(Object.fromEntries((await q('select key,value from settings')).rows.map(r => [r.key, r.value])))));
router.put('/settings', need('admin'), h(async (req, res) => { bustSettings();
  for (const k of KEYS) if (k in req.body) await q('insert into settings(key,value) values($1,$2) on conflict(key) do update set value=$2', [k, String(req.body[k])]);
  audit(req.user.id, 'settings', { keys: Object.keys(req.body) }); res.json({ ok: true });
}));
// Agent persona file (SOUL.md) — admin-only view/edit with instant hot-reload of the agent prompt.
router.get('/soul', need('admin'), h(async (req, res) => {
  let content = '';
  try { content = fs.readFileSync(SOUL_PATH, 'utf8'); } catch {}
  res.json({ content });
}));
router.put('/soul', need('admin'), h(async (req, res) => {
  const content = String(req.body.content || '');
  if (content.trim().length < 100 || content.length > 20000) throw httpError(400, 'Soul must be 100-20000 characters');
  const tmp = SOUL_PATH + '.tmp';
  fs.writeFileSync(tmp, content.endsWith('\n') ? content : content + '\n');
  fs.renameSync(tmp, SOUL_PATH);
  ai.reloadSoul();
  audit(req.user.id, 'soul_update', { len: content.length });
  res.json({ ok: true });
}));
router.get('/audit', need('admin'), h(async (req, res) => res.json((await q('select a.*,s.name staff from audit_logs a left join staff s on s.id=a.staff_id order by a.id desc limit 200')).rows)));

// ---- image upload -> Contabo Object Storage
const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 }, fileFilter: (r, f, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(f.mimetype)) });
let s3; const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const getS3 = () => s3 || (s3 = new S3Client({ region: 'default', endpoint: process.env.S3_ENDPOINT, forcePathStyle: true, credentials: { accessKeyId: process.env.S3_KEY, secretAccessKey: process.env.S3_SECRET } }));
const s3pub = () => (process.env.S3_PUBLIC_BASE || '').replace(/\/$/, '');
// Reusable image library: every object under products/ in Contabo, annotated with the product using it (if any).
router.get('/images', need('manager'), h(async (req, res) => {
  const pub = s3pub(), used = new Map();
  for (const r of (await q(`select image_url,name from products where image_url is not null and image_url<>''`)).rows) if (!used.has(r.image_url)) used.set(r.image_url, r.name);
  let token, objs = [];
  try {
    do { const r = await getS3().send(new ListObjectsV2Command({ Bucket: process.env.S3_BUCKET, Prefix: 'products/', MaxKeys: 200, ...(token ? { ContinuationToken: token } : {}) }));
      objs.push(...(r.Contents || [])); token = r.IsTruncated ? r.NextContinuationToken : null; } while (token && objs.length < 600);
  } catch (e) { console.error('s3 list', e.message); }
  objs.sort((x, y) => new Date(y.LastModified) - new Date(x.LastModified));
  const items = [], seenU = new Set();
  for (const o of objs) { const url = pub + '/' + o.Key; if (seenU.has(url)) continue; seenU.add(url); items.push({ url, name: used.get(url) || null }); }
  for (const [url, name] of used) if (!seenU.has(url)) items.push({ url, name });
  res.json(items.slice(0, 300));
}));
router.post('/upload', need('manager'), up.single('file'), h(async (req, res) => {
  if (!req.file) throw httpError(400, 'JPG, PNG or WebP under 5MB only');
  const key = `products/${crypto.randomUUID()}.${EXT[req.file.mimetype]}`;
  await getS3().send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: req.file.buffer, ContentType: req.file.mimetype }));
  res.json({ url: `${s3pub()}/${key}` });
}));
module.exports = router;

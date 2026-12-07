const router = require('express').Router();
const jwt = require('jsonwebtoken'), bcrypt = require('bcryptjs'), multer = require('multer'), crypto = require('crypto');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { q } = require('../db');
const { audit, httpError, bus } = require('../util');
const orders = require('../orders');
const wa = require('../whatsapp');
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
router.use(auth);
router.get('/auth/me', (req, res) => res.json(req.user));

// ---- stats
router.get('/stats', h(async (req, res) => {
  const paid = `status in('paid','shipped','delivered')`, d = `(created_at at time zone 'Africa/Nairobi')::date`;
  const one = async s => (await q(s)).rows[0];
  const today = await one(`select coalesce(sum(total),0) revenue,count(*) orders from orders where ${paid} and ${d}=(now() at time zone 'Africa/Nairobi')::date`);
  const all = await one(`select coalesce(sum(total),0) revenue,count(*) orders from orders where ${paid}`);
  const pending = (await one(`select count(*) n from orders where status in('paid','review')`)).n;
  const customers = (await one(`select count(*) n from customers`)).n;
  const low = (await q(`select id,name,stock-reserved available from products where active and stock-reserved<=low_stock_at order by 3 limit 10`)).rows;
  const series = (await q(`select to_char(g,'DD Mon') day,coalesce(sum(o.total),0) revenue from generate_series((now() at time zone 'Africa/Nairobi')::date-13,(now() at time zone 'Africa/Nairobi')::date,'1 day') g left join orders o on (o.created_at at time zone 'Africa/Nairobi')::date=g::date and o.${paid} group by g order by g`)).rows;
  const top = (await q(`select oi.name,sum(oi.qty) qty from order_items oi join orders o on o.id=oi.order_id where o.${paid} group by oi.name order by 2 desc limit 5`)).rows;
  res.json({ today, all, toFulfil: pending, customers, low, series, top });
}));

// ---- categories & products
router.get('/categories', h(async (req, res) => res.json((await q('select * from categories order by name')).rows)));
router.post('/categories', need('manager'), h(async (req, res) => { const n = String(req.body.name || '').trim(); if (!n) throw httpError(400, 'Name required'); await q('insert into categories(name) values($1) on conflict do nothing', [n]); audit(req.user.id, 'category_add', { n }); res.json({ ok: true }); }));
router.delete('/categories/:id', need('manager'), h(async (req, res) => { await q('delete from categories where id=$1', [req.params.id]); res.json({ ok: true }); }));

router.get('/products', h(async (req, res) => res.json((await q(`select p.*,p.stock-p.reserved available,c.name category from products p left join categories c on c.id=p.category_id where ($1='' or p.name ilike '%'||$1||'%') order by p.active desc,p.id desc limit 300`, [req.query.q || ''])).rows)));
const pf = b => {
  const price = Number(b.price), stock = parseInt(b.stock, 10);
  if (!String(b.name || '').trim() || !(price >= 0) || !(stock >= 0)) throw httpError(400, 'Name, price and stock are required');
  return [b.name.trim(), String(b.description || '').slice(0, 2000), price, b.image_url || null, stock, b.category_id || null, parseInt(b.low_stock_at, 10) || 5];
};
router.post('/products', need('manager'), h(async (req, res) => {
  const r = (await q('insert into products(name,description,price,image_url,stock,category_id,low_stock_at) values($1,$2,$3,$4,$5,$6,$7) returning id', pf(req.body))).rows[0];
  await q(`insert into stock_movements(product_id,kind,qty,staff_id,note) values($1,'initial',$2,$3,'created')`, [r.id, req.body.stock | 0, req.user.id]);
  audit(req.user.id, 'product_add', { id: r.id }); res.json(r);
}));
router.put('/products/:id', need('manager'), h(async (req, res) => {
  const a = pf(req.body);
  const old = (await q('select stock from products where id=$1', [req.params.id])).rows[0]; if (!old) throw httpError(404, 'Not found');
  try { await q('update products set name=$1,description=$2,price=$3,image_url=$4,stock=$5,category_id=$6,low_stock_at=$7,active=coalesce($9,active) where id=$8', [...a, req.params.id, req.body.active]); }
  catch (e) { if (e.code === '23514') throw httpError(400, 'Stock cannot be below reserved units'); throw e; }
  if (old.stock !== a[4]) await q(`insert into stock_movements(product_id,kind,qty,staff_id,note) values($1,'adjust',$2,$3,'edit')`, [req.params.id, a[4] - old.stock, req.user.id]);
  audit(req.user.id, 'product_edit', { id: req.params.id }); res.json({ ok: true });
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
router.get('/conversations', h(async (req, res) => res.json((await q(`select c.id,c.phone,c.name,c.human_handoff,m.body last,m.created_at from customers c join lateral(select body,created_at from messages where customer_id=c.id order by id desc limit 1) m on true order by m.created_at desc limit 100`)).rows)));
router.get('/conversations/:id', h(async (req, res) => res.json((await q('select direction,body,created_at from messages where customer_id=$1 order by id desc limit 100', [req.params.id])).rows.reverse())));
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
router.put('/settings', need('admin'), h(async (req, res) => {
  for (const k of KEYS) if (k in req.body) await q('insert into settings(key,value) values($1,$2) on conflict(key) do update set value=$2', [k, String(req.body[k])]);
  audit(req.user.id, 'settings', { keys: Object.keys(req.body) }); res.json({ ok: true });
}));
router.get('/audit', need('admin'), h(async (req, res) => res.json((await q('select a.*,s.name staff from audit_logs a left join staff s on s.id=a.staff_id order by a.id desc limit 200')).rows)));

// ---- image upload -> Contabo Object Storage
const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (r, f, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(f.mimetype)) });
let s3; const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
router.post('/upload', need('manager'), up.single('file'), h(async (req, res) => {
  if (!req.file) throw httpError(400, 'JPG, PNG or WebP under 5MB only');
  s3 = s3 || new S3Client({ region: 'default', endpoint: process.env.S3_ENDPOINT, forcePathStyle: true, credentials: { accessKeyId: process.env.S3_KEY, secretAccessKey: process.env.S3_SECRET } });
  const key = `products/${crypto.randomUUID()}.${EXT[req.file.mimetype]}`;
  await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: req.file.buffer, ContentType: req.file.mimetype }));
  res.json({ url: `${process.env.S3_PUBLIC_BASE}/${key}` });
}));
module.exports = router;

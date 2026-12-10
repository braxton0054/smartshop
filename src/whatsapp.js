// WhatsApp via OpenWA API (OPENWA_API_URL + OPENWA_API_KEY, Bearer auth). No QR/Chromium:
// the session is connected in the OpenWA dashboard. Incoming messages arrive by polling
// GET /sessions/:id/messages (robust behind NAT/no public URL); if BASE_URL is public we
// also register a webhook (POST /webhooks/openwa) and dedupe between the two paths.
const { q } = require('./db');
const ai = require('./ai');
const orders = require('./orders');
const { bus, setting } = require('./util');
const { notify } = require('./mail');

const POLL_MS = +process.env.OPENWA_POLL_MS || 2500;
const POLL_LIMIT = 50;
const chains = new Map(), hits = new Map();
const seen = new Set(); // processed message ids (poll + webhook dedupe)
let seeded = false, polling = false, chatMap = new Map(), chatMapAt = 0, chatMapInflight = null, colReady = null;

const cfg = () => ({
  base: (process.env.OPENWA_API_URL || '').replace(/\/$/, ''),
  key: process.env.OPENWA_API_KEY || '',
  sid: process.env.OPENWA_SESSION || process.env.OPENWA_SESSION_ID || '',
});

async function api(path, { method = 'GET', body } = {}) {
  const { base, key } = cfg();
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 30000);
  try {
    const r = await fetch(base.replace(/\/api$/, '') + '/api' + path, { method, signal: ac.signal, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {}
    if (!r.ok) throw new Error(`OpenWA ${method} ${path} HTTP ${r.status} ${String(j?.message || txt || '').slice(0, 200)}`);
    return j;
  } finally { clearTimeout(t); }
}

const ensureColumn = () => colReady || (colReady = q(`
alter table customers add column if not exists chat_id text;
alter table customers add column if not exists last_seen_at timestamptz;
alter table customers add column if not exists memory jsonb not null default '{}'::jsonb;
update customers set last_seen_at=created_at where last_seen_at is null;
alter table orders add column if not exists email text;
alter table messages add column if not exists source text;
alter table messages add column if not exists wa_id text;
create unique index if not exists idx_messages_wa on messages(wa_id) where wa_id is not null;
create table if not exists brands(id serial primary key,name text unique not null);
alter table categories add column if not exists parent_id int references categories(id) on delete set null;
alter table products add column if not exists brand_id int references brands(id) on delete set null;
alter table products add column if not exists model text default '';
alter table products add column if not exists sku text default '';
alter table products add column if not exists condition text default 'new';
alter table products add column if not exists compare_at_price numeric(12,2);
alter table products add column if not exists key_features text default '';
alter table products add column if not exists weight text default '';
alter table products add column if not exists dimensions text default '';
alter table products add column if not exists shipping_class text default '';
alter table products add column if not exists dispatch_time text default '';
alter table products add column if not exists return_eligible boolean default true;
alter table products add column if not exists status text not null default 'published';
update products set status='archived' where not active and status='published';
create table if not exists product_images(id serial primary key,product_id int references products(id) on delete cascade,url text not null,position int not null default 0,unique(product_id,position));
create table if not exists product_attributes(id serial primary key,product_id int references products(id) on delete cascade,key text not null,value text not null,unique(product_id,key));
create table if not exists category_attributes(id serial primary key,category_id int references categories(id) on delete cascade,key text not null,label text not null,type text not null default 'text',options jsonb default '[]',required boolean default false,sort int default 0,unique(category_id,key));
insert into product_images(product_id,url,position) select id,image_url,0 from products where image_url is not null and image_url<>'' on conflict do nothing;
`).then(() => {}));
const markSeen = id => { if (!id) return; seen.add(id); if (seen.size > 10000) { let n = seen.size - 5000; for (const x of seen) { if (--n < 0) break; seen.delete(x); } } };

async function refreshChatMap(force = false) {
  if (!force && Date.now() - chatMapAt < 30000) return;
  if (chatMapInflight) return chatMapInflight;
  chatMapInflight = (async () => {
    try {
      const { sid } = cfg();
      const chats = await api(`/sessions/${sid}/chats?limit=100`);
      const m = new Map();
      for (const c of chats || []) { const ph = String(c.phone || '').replace(/\D/g, ''); if (c.id && ph) m.set(c.id, ph); }
      if (m.size) chatMap = m;
      chatMapAt = Date.now();
    } catch (e) { console.error('wa chats', e.message); }
    finally { chatMapInflight = null; }
  })();
  return chatMapInflight;
}

// Incoming chatIds may be "<lid>@lid" (no phone). Resolve via the chats list (id -> phone);
// fall back to the numeric id so the conversation still works (sends use the stored chatId).
async function resolvePhone(chatId) {
  const [num, suffix] = String(chatId || '').split('@');
  const digits = num.replace(/\D/g, '');
  if (!digits) return null;
  if (suffix !== 'lid') return digits;
  if (!chatMap.has(chatId)) await refreshChatMap();
  return chatMap.get(chatId) || digits;
}

function normalize(m) {
  if (!m || typeof m !== 'object') return null;
  const isVote = ['poll_vote', 'vote', 'vote_update', 'poll_update'].includes(m.type);
  const voted = (m.selectedOptions || m.selected_options || []).map(o => (typeof o === 'object' ? o.name : o)).filter(Boolean).join(', ');
  const body = String(isVote ? `[poll vote] ${voted || m.body || m.text || 'voted'}` : (m.body ?? m.text ?? m._data?.body ?? '')).slice(0, 4000);
  const chatId = String(m.chatId || m.from || (typeof m.voter === 'string' ? m.voter : '') || m.chat?.id || '');
  const direction = m.direction || (m.fromMe === true ? 'outgoing' : m.fromMe === false ? 'incoming' : undefined);
  const isGroup = chatId.endsWith('@g.us') || m.isGroupMsg === true || m.isGroup === true;
  const type = isVote ? 'chat' : (m.type === 'text' ? 'chat' : m.type);
  const pushname = (typeof m.chatName === 'string' && m.chatName && !/^\d+$/.test(m.chatName)) ? m.chatName : (m.sender?.pushname || m.pushname || null);
  return { id: m.id || m.waMessageId || null, chatId, body, type, direction, isGroup, pushname };
}

// source: customer | ai | human | system | openwa (sent from the OpenWA number/dashboard, imported by polling)
const log = (cid, dir, body, source = null, waId = null) => q('insert into messages(customer_id,direction,body,source,wa_id) values($1,$2,$3,$4,$5) on conflict do nothing', [cid, dir, String(body).slice(0, 4000), source, waId]);

async function sendImageFor(chatId, url, caption) {
  if (!/^https:\/\//.test(url || '')) throw new Error('image url must be https');
  const { sid } = cfg();
  await api(`/sessions/${sid}/messages/send-image`, { method: 'POST', body: { chatId, url, caption: caption || '' } });
}

// Native WhatsApp poll (OpenWA POST /messages/send-poll {chatId, name, options}); logged as an AI message.
async function sendPollFor(chatId, name, options, cid) {
  const { sid } = cfg();
  const r = await api(`/sessions/${sid}/messages/send-poll`, { method: 'POST', body: { chatId, name: String(name).slice(0, 120), options: (options || []).map(o => String(o).slice(0, 60)).slice(0, 12) } });
  const waId = r?.waMessageId || r?.id || r?.message?.waMessageId || r?.message?.id || null;
  if (waId) markSeen(waId);
  if (cid) await log(cid, 'out', `Poll: ${name}\n${(options || []).join(' | ')}`, 'ai', waId);
  return r;
}

const send = async (phone, text, cid, source = 'human') => {
  const { sid } = cfg();
  if (!sid) throw new Error('WhatsApp API not configured');
  let chatId = `${phone}@c.us`;
  try { await ensureColumn(); const r = (await q('select chat_id from customers where phone=$1', [phone])).rows[0]; if (r?.chat_id) chatId = r.chat_id; } catch {}
  const sent = await api(`/sessions/${sid}/messages/send-text`, { method: 'POST', body: { chatId, text: String(text) } });
  const waId = sent?.waMessageId || sent?.id || sent?.message?.waMessageId || sent?.message?.id || null;
  if (waId) markSeen(waId); // poll will see this outgoing message later; don't re-import it as 'openwa'
  if (cid) await log(cid, 'out', text, source, waId);
};
exports.send = send;

async function handle(raw) {
  const msg = normalize(raw);
  if (!msg || msg.isGroup || msg.direction === 'outgoing' || msg.type !== 'chat' || !msg.body) return;
  if (msg.id && seen.has(msg.id)) return;
  // DB-level dedupe: cold serverless instances start with an empty in-memory set, so also check wa_id.
  if (msg.id) { try { if ((await q('select 1 from messages where wa_id=$1 limit 1', [msg.id])).rows[0]) { markSeen(msg.id); return; } } catch {} markSeen(msg.id); }
  const phone = await resolvePhone(msg.chatId);
  if (!phone) return;
  const now = Date.now(), h = (hits.get(phone) || []).filter(t => now - t < 60000);
  if (h.length >= 20) return; hits.set(phone, [...h, now]);
  const prev = chains.get(phone) || Promise.resolve();
  const run = prev.then(() => processMsg(msg, phone)).catch(e => console.error('wa', e));
  chains.set(phone, run);
  return run; // callers on serverless await this so the function isn't frozen mid-reply
}

async function processMsg(msg, phone) {
  await ensureColumn();
  const c = (await q(`insert into customers(phone,name,chat_id,last_seen_at) values($1,$2,$3,now()) on conflict(phone) do update set name=coalesce(excluded.name,customers.name),chat_id=coalesce(excluded.chat_id,customers.chat_id),last_seen_at=now() returning *`, [phone, msg.pushname, msg.chatId || null])).rows[0];
  await log(c.id, 'in', msg.body, 'customer', msg.id);
  if (c.human_handoff || (await setting('ai_enabled', 'true')) !== 'true') return;
  if (!c.terms_sent) {
    const url = await setting('terms_url');
    if (url) await send(phone, `Welcome to ${await setting('business_name', 'SmartShop')}. By placing an order you agree to our Terms & Conditions: ${url}`, c.id, 'system');
    await q('update customers set terms_sent=true where id=$1', [c.id]);
  }
  const text = await ai.reply(c, { sendImage: (url, cap) => sendImageFor(msg.chatId, url, cap), sendPoll: (name, options) => sendPollFor(msg.chatId, name, options, c.id) });
  if (text) await send(phone, text, c.id, 'ai');
}

// Outgoing messages sent from the OpenWA number itself (phone/dashboard, outside this app):
// import them into the customer's thread as source='openwa' so staff see the full conversation.
// Scoped to existing customers only — other chats on the same WhatsApp number are not shop customers.
async function importOutgoing(raw) {
  const msg = normalize(raw);
  if (!msg || msg.isGroup || msg.type !== 'chat' || !msg.body || !msg.id || seen.has(msg.id)) return;
  markSeen(msg.id);
  await ensureColumn();
  const phone = await resolvePhone(msg.chatId);
  if (!phone) return;
  const cust = (await q('select id from customers where phone=$1 or chat_id=$2 limit 1', [phone, msg.chatId])).rows[0];
  if (!cust) return;
  const dup = (await q(`select 1 from messages where wa_id=$1 or (customer_id=$2 and direction='out' and body=$3 and created_at>now()-interval '2 minutes') limit 1`, [msg.id, cust.id, msg.body])).rows[0];
  if (!dup) await log(cust.id, 'out', msg.body, 'openwa', msg.id);
}

// force=true (cron/serverless cold starts): process everything fetched — DB wa_id dedupe in
// handle()/importOutgoing makes replay safe. Default local polling seeds once and skips history.
async function pollOnce(force = false) {
  if (polling) return; polling = true;
  try {
    const { sid } = cfg();
    const j = await api(`/sessions/${sid}/messages?limit=${POLL_LIMIT}`);
    const arr = (j.messages || []).slice().reverse(); // API returns newest first; process oldest first
    if (!seeded && !force) { for (const m of arr) markSeen(m.id || m.waMessageId); seeded = true; console.log(`WhatsApp: seeded ${arr.length} existing messages, polling every ${POLL_MS}ms`); return; }
    seeded = true;
    // Force (cron) mode: only recent messages — prevents replaying history on cold starts and keeps ticks fast.
    const todo = force ? arr.filter(m => !m.timestamp || m.timestamp >= Date.now() / 1000 - 600) : arr;
    for (const m of todo) { if (m.direction === 'outgoing') await importOutgoing(m); else await handle(m); }
    if (force) console.log('wa poll(force): processed', todo.length, 'recent of', arr.length, 'fetched');
  } catch (e) { console.error('wa poll', e.message); }
  finally { polling = false; }
}
exports.pollOnce = pollOnce;
exports.ensureWebhook = ensureWebhook;

// Register our webhook when BASE_URL is publicly reachable; polling covers all other cases.
async function ensureWebhook() {
  const { sid } = cfg();
  let host = ''; try { host = new URL(process.env.BASE_URL || '').hostname; } catch {}
  if (!host || /yourdomain|localhost|127\.0\.0\.1|example/.test(host)) { console.log('WhatsApp: BASE_URL not public, polling only (no webhook)'); return; }
  const url = `${process.env.BASE_URL.replace(/\/$/, '')}/webhooks/openwa?token=${process.env.WEBHOOK_SECRET}`;
  const list = await api(`/sessions/${sid}/webhooks`);
  if ((list || []).some(w => w.url === url)) return;
  await api(`/sessions/${sid}/webhooks`, { method: 'POST', body: { url, events: ['message.received'] } });
  console.log('WhatsApp: webhook registered at ' + url.replace(/token=.*/, 'token=***'));
}

exports.handleWebhook = async (payload) => {
  const { sid } = cfg();
  if (payload?.sessionId && sid && payload.sessionId !== sid) return;
  if (payload?.event && !/message/i.test(String(payload.event))) return;
  await handle(payload?.data?.message || payload?.message || payload?.data || payload);
};

exports.ensureSchema = ensureColumn;

// Shop's own WhatsApp number (for storefront wa.me links): settings override, else the OpenWA session's number (cached 10 min).
let _phoneCache = '', _phoneAt = 0;
exports.sessionPhone = async () => {
  if (_phoneCache && Date.now() - _phoneAt < 600000) return _phoneCache;
  const { sid } = cfg(); if (!sid) return '';
  const s = await api(`/sessions/${sid}`);
  _phoneCache = String(s.phone || '').replace(/\D/g, ''); _phoneAt = Date.now();
  return _phoneCache;
};

exports.start = async () => {
  const { base, key, sid } = cfg();
  if (!base || !key || !sid) throw new Error('WhatsApp API env missing: set OPENWA_API_URL, OPENWA_API_KEY and OPENWA_SESSION');
  await ensureColumn();
  const s = await api(`/sessions/${sid}`);
  if (s.status !== 'ready') throw new Error(`OpenWA session not ready (status=${s.status}) — connect it in the OpenWA dashboard first`);
  await refreshChatMap(true);
  await ensureWebhook().catch(e => console.error('wa webhook ensure', e.message));
  await pollOnce(); // seeds dedupe set with existing messages (no replay)
  setInterval(() => { pollOnce().catch(e => console.error('wa poll', e.message)); }, POLL_MS).unref?.();
  console.log('WhatsApp connected via OpenWA API');
};

const money = n => 'KES ' + Number(n).toLocaleString('en-KE');
const to = async (orderId, fn) => { const o = await orders.info(orderId); if (o) await fn(o).catch(e => console.error('notify', e.message)); };
bus.on('order:paid', ({ orderId, receipt }) => to(orderId, async o => {
  await send(o.wa_phone, `✅ Payment received${receipt ? ' (' + receipt + ')' : ''}!\nOrder #${o.id}\n${o.items.map(i => `• ${i.qty} x ${i.name}`).join('\n')}\nTotal: ${money(o.total)}\nDelivery to: ${o.address}\nWe'll update you when it ships. Reply anytime to track.`, o.customer_id, 'system');
  notify(`New paid order #${o.id}`, `${money(o.total)} - ${o.customer_name || o.wa_phone}\n${o.address}`);
}));
bus.on('order:review', ({ orderId }) => to(orderId, async o => { await send(o.wa_phone, `⚠️ We received your payment for order #${o.id} after the reservation expired. Our team is checking stock and will contact you shortly.`, o.customer_id, 'system'); notify(`Order #${o.id} needs review`, 'Paid after expiry; stock was released. Refund or fulfil manually.'); }));
bus.on('order:released', ({ orderId, status }) => to(orderId, o => send(o.wa_phone, status === 'expired' ? `❌ Order #${o.id} expired because no payment was received. Your items were released. Message us to try again.` : `⚠️ Payment for order #${o.id} did not go through. Message us to try again.`, o.customer_id, 'system')));
bus.on('order:update', ({ orderId, status, note }) => to(orderId, o => send(o.wa_phone, `📦 Order #${o.id} is now: ${status.toUpperCase()}${note ? '\n' + note : ''}`, o.customer_id, 'system')));
bus.on('handoff', async ({ customerId, reason }) => { const c = (await q('select phone from customers where id=$1', [customerId])).rows[0]; notify('Customer needs a human', `${c?.phone}: ${reason || ''}`); });

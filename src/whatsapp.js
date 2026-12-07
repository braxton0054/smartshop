// OpenWA (@open-wa/wa-automate). First run: scan the QR shown in the terminal / pm2 logs.
const { create } = require('@open-wa/wa-automate');
const { q } = require('./db');
const ai = require('./ai');
const orders = require('./orders');
const { bus, setting } = require('./util');
const { notify } = require('./mail');
let client; const chains = new Map(); const hits = new Map();

const log = (cid, dir, body) => q('insert into messages(customer_id,direction,body) values($1,$2,$3)', [cid, dir, String(body).slice(0, 4000)]);
const send = async (phone, text, cid) => {
  if (!client) throw new Error('WhatsApp not connected');
  await client.sendText(phone + '@c.us', text);
  if (cid) await log(cid, 'out', text);
};
exports.send = send;

async function handle(msg) {
  if (msg.isGroupMsg || msg.fromMe || msg.type !== 'chat' || !msg.body) return;
  const phone = msg.from.replace('@c.us', '');
  const now = Date.now(), h = (hits.get(phone) || []).filter(t => now - t < 60000);
  if (h.length >= 20) return; hits.set(phone, [...h, now]);
  const prev = chains.get(phone) || Promise.resolve();
  chains.set(phone, prev.then(() => process(msg, phone)).catch(e => console.error('wa', e)));
}
async function process(msg, phone) {
  const c = (await q(`insert into customers(phone,name) values($1,$2) on conflict(phone) do update set name=coalesce(customers.name,excluded.name) returning *`, [phone, msg.sender?.pushname || null])).rows[0];
  await log(c.id, 'in', msg.body);
  if (c.human_handoff || (await setting('ai_enabled', 'true')) !== 'true') return;
  if (!c.terms_sent) {
    const url = await setting('terms_url');
    if (url) await send(phone, `Welcome to ${await setting('business_name', 'SmartShop')}! By ordering you agree to our Terms & Conditions: ${url}`, c.id);
    await q('update customers set terms_sent=true where id=$1', [c.id]);
  }
  await client.simulateTyping(msg.from, true).catch(() => {});
  const text = await ai.reply(c, { sendImage: (url, cap) => client.sendImage(msg.from, url, 'product.jpg', cap) });
  if (text) await send(phone, text, c.id);
}

exports.start = async () => {
  client = await create({ sessionId: 'smartshop', multiDevice: true, headless: true, qrTimeout: 0, authTimeout: 0, disableSpins: true, killProcessOnBrowserClose: false, chromiumArgs: ['--no-sandbox', '--disable-setuid-sandbox'] });
  client.onMessage(handle);
  console.log('WhatsApp connected');
};

const money = n => 'KES ' + Number(n).toLocaleString('en-KE');
const to = async (orderId, fn) => { const o = await orders.info(orderId); if (o) await fn(o).catch(e => console.error('notify', e.message)); };
bus.on('order:paid', ({ orderId, receipt }) => to(orderId, async o => {
  await send(o.wa_phone, `✅ Payment received${receipt ? ' (' + receipt + ')' : ''}!\nOrder #${o.id}\n${o.items.map(i => `• ${i.qty} x ${i.name}`).join('\n')}\nTotal: ${money(o.total)}\nDelivery to: ${o.address}\nWe'll update you when it ships. Reply anytime to track.`, o.customer_id);
  notify(`New paid order #${o.id}`, `${money(o.total)} - ${o.customer_name || o.wa_phone}\n${o.address}`);
}));
bus.on('order:review', ({ orderId }) => to(orderId, async o => { await send(o.wa_phone, `We received your payment for order #${o.id} after the reservation expired. Our team is checking stock and will contact you shortly.`, o.customer_id); notify(`Order #${o.id} needs review`, 'Paid after expiry; stock was released. Refund or fulfil manually.'); }));
bus.on('order:released', ({ orderId, status }) => to(orderId, o => send(o.wa_phone, status === 'expired' ? `Order #${o.id} expired because no payment was received. Your items were released. Message us to try again.` : `Payment for order #${o.id} did not go through. Message us to try again.`, o.customer_id)));
bus.on('order:update', ({ orderId, status, note }) => to(orderId, o => send(o.wa_phone, `📦 Order #${o.id} is now: ${status.toUpperCase()}${note ? '\n' + note : ''}`, o.customer_id)));
bus.on('handoff', async ({ customerId, reason }) => { const c = (await q('select phone from customers where id=$1', [customerId])).rows[0]; notify('Customer needs a human', `${c?.phone}: ${reason || ''}`); });

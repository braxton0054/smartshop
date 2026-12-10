const { q, tx } = require('./db');
const payhero = require('./payhero');
const { bus, audit } = require('./util');
const { sendTo } = require('./mail');
const { expiryQueue } = require('./queue');
const HOLD_MIN = 10;

// Create order, reserve stock, send STK push.
exports.checkout = async ({ customerId, phone, address, name, email }) => {
  const order = await tx(async c => {
    const items = (await c.query(`select ci.product_id,ci.qty,p.name,p.price from cart_items ci join products p on p.id=ci.product_id where ci.customer_id=$1 order by ci.product_id`, [customerId])).rows;
    if (!items.length) throw new Error('Cart is empty');
    let total = 0;
    for (const i of items) {
      const r = await c.query('update products set reserved=reserved+$2 where id=$1 and active and stock-reserved>=$2 returning id', [i.product_id, i.qty]);
      if (!r.rowCount) throw new Error(`Not enough stock for ${i.name}`);
      total += i.price * i.qty;
    }
    total += Number((await c.query(`select value from settings where key='delivery_fee'`)).rows[0]?.value || 0);
    const o = (await c.query(`insert into orders(customer_id,status,total,address,phone,expires_at,email) values($1,'awaiting_payment',$2,$3,$4,now()+($5||' minutes')::interval,$6) returning *`, [customerId, total, address, phone, HOLD_MIN, email || null])).rows[0];
    for (const i of items) {
      await c.query('insert into order_items(order_id,product_id,name,price,qty) values($1,$2,$3,$4,$5)', [o.id, i.product_id, i.name, i.price, i.qty]);
      await c.query(`insert into stock_movements(product_id,kind,qty,order_id) values($1,'reserve',$2,$3)`, [i.product_id, i.qty, o.id]);
    }
    await c.query('delete from cart_items where customer_id=$1', [customerId]);
    await c.query('update customers set address=$2 where id=$1', [customerId, address]);
    return o;
  });
  const ref = `SS${order.id}-${Date.now().toString(36)}`;
  try {
    await q(`insert into payments(order_id,external_ref,amount,phone,status) values($1,$2,$3,$4,'pending')`, [order.id, ref, order.total, phone]);
    const r = await payhero.stk({ amount: Math.round(order.total), phone, ref, name });
    await q('update payments set checkout_ref=$2 where external_ref=$1', [ref, r.reference || null]);
    await expiryQueue.add('expire', { orderId: order.id }, { delay: HOLD_MIN * 60000 + 15000, jobId: 'exp-' + order.id });
    return order;
  } catch (e) {
    console.error('STK failed', e.message);
    await release(order.id, 'failed');
    throw new Error('Could not send the M-Pesa prompt. Please try again.');
  }
};

// Release reserved stock (only from awaiting_payment). Idempotent.
async function release(orderId, newStatus) {
  const done = await tx(async c => {
    const o = (await c.query('select * from orders where id=$1 for update', [orderId])).rows[0];
    if (!o || o.status !== 'awaiting_payment') return false;
    const items = (await c.query('select product_id,qty from order_items where order_id=$1', [orderId])).rows;
    for (const i of items) {
      await c.query('update products set reserved=greatest(reserved-$2,0) where id=$1', [i.product_id, i.qty]);
      await c.query(`insert into stock_movements(product_id,kind,qty,order_id) values($1,'release',$2,$3)`, [i.product_id, i.qty, orderId]);
    }
    await c.query(`update orders set status=$2,updated_at=now() where id=$1`, [orderId, newStatus]);
    await c.query(`update payments set status=$2,updated_at=now() where order_id=$1 and status='pending'`, [orderId, newStatus]);
    return true;
  });
  if (done) bus.emit('order:released', { orderId, status: newStatus });
  return done;
}
exports.release = release;

// Verify with PayHero, then mark paid atomically. Safe to call many times (callback + sweep).
async function confirm(externalRef, callbackBody) {
  const pay = (await q('select * from payments where external_ref=$1', [externalRef])).rows[0];
  if (!pay) return 'unknown';
  if (pay.status === 'success') return 'duplicate';
  let s;
  try { s = await payhero.status(pay.checkout_ref); } catch (e) { console.error('verify', e.message); return 'verify_error'; }
  const st = String(s.status || '').toUpperCase();
  if (st === 'FAILED') { await release(pay.order_id, 'failed'); return 'failed'; }
  if (st !== 'SUCCESS') return 'pending';
  if (s.amount != null && Number(s.amount) < Math.round(pay.amount)) { await audit(null, 'payment_amount_mismatch', { externalRef, s }); return 'amount_mismatch'; }
  const receipt = callbackBody?.MpesaReceiptNumber || s.provider_reference || null;
  const result = await tx(async c => {
    const p = (await c.query('select * from payments where id=$1 for update', [pay.id])).rows[0];
    if (p.status === 'success') return 'duplicate';
    await c.query(`update payments set status='success',mpesa_receipt=$2,raw=$3,updated_at=now() where id=$1`, [p.id, receipt, JSON.stringify({ status: s, callback: callbackBody || null })]);
    const o = (await c.query('select * from orders where id=$1 for update', [p.order_id])).rows[0];
    if (o.status !== 'awaiting_payment') { // paid after expiry: stock was released -> manual review/refund
      await c.query(`update orders set status='review',updated_at=now() where id=$1`, [o.id]);
      return 'review';
    }
    const items = (await c.query('select product_id,qty from order_items where order_id=$1', [o.id])).rows;
    for (const i of items) {
      await c.query('update products set stock=stock-$2,reserved=reserved-$2 where id=$1', [i.product_id, i.qty]);
      await c.query(`insert into stock_movements(product_id,kind,qty,order_id) values($1,'sale',$2,$3)`, [i.product_id, i.qty, o.id]);
    }
    await c.query(`update orders set status='paid',updated_at=now() where id=$1`, [o.id]);
    return 'paid';
  });
  if (result === 'paid' || result === 'review') bus.emit('order:' + result, { orderId: pay.order_id, receipt });
  // Emailed invoice to the address the customer gave at checkout (paid orders only).
  if (result === 'paid' || result === 'review') {
    const ord = (await q('select email,total,address,phone from orders where id=$1', [pay.order_id])).rows[0];
    if (ord?.email) {
      const items = (await q('select name,qty,price from order_items where order_id=$1', [pay.order_id])).rows;
      const body = `SmartShop invoice\nOrder #${pay.order_id}${receipt ? ` | M-Pesa receipt: ${receipt}` : ''}\n\n${items.map(i => `${i.qty} x ${i.name} — KES ${Number(i.price) * i.qty}`).join('\n')}\nTotal: KES ${ord.total}\nDelivery to: ${ord.address || '-'} | Payment phone: ${ord.phone || '-'}\n\nThank you for shopping with SmartShop.`;
      sendTo(ord.email, `SmartShop invoice #${pay.order_id}`, body).then(ok => { if (ok) console.log('invoice emailed order', pay.order_id, 'to', ord.email); }).catch(e => console.error('invoice mail', e.message));
    }
  }
  return result;
}
exports.confirm = confirm;

// Called on expiry: ask PayHero first (callback may have been lost), then release.
exports.reconcile = async orderId => {
  const pay = (await q(`select external_ref from payments where order_id=$1 order by id desc limit 1`, [orderId])).rows[0];
  if (pay) { const r = await confirm(pay.external_ref); if (r === 'paid' || r === 'review') return r; }
  return release(orderId, 'expired');
};

exports.info = async orderId => {
  const o = (await q(`select o.*,c.phone wa_phone,c.name customer_name from orders o join customers c on c.id=o.customer_id where o.id=$1`, [orderId])).rows[0];
  if (o) o.items = (await q('select name,price,qty from order_items where order_id=$1', [orderId])).rows;
  return o;
};

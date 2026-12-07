const router = require('express').Router();
const crypto = require('crypto');
const orders = require('../orders');
const ok = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// PayHero callback. The token only filters noise; real trust comes from orders.confirm() re-checking PayHero's status API.
router.post('/payhero', (req, res) => {
  if (!ok(req.query.token, process.env.WEBHOOK_SECRET)) return res.sendStatus(401);
  res.sendStatus(200);
  const r = req.body?.response || {};
  if (!r.ExternalReference) return;
  orders.confirm(r.ExternalReference, r).then(x => console.log('payhero cb', r.ExternalReference, x)).catch(e => console.error('cb', e));
});
module.exports = router;

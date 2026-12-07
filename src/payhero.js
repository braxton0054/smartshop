// PayHero M-Pesa STK push. Confirm field names against https://payhero.co.ke docs if their API changes.
const base = 'https://backend.payhero.co.ke/api/v2';
const headers = () => ({ 'Content-Type': 'application/json', Authorization: process.env.PAYHERO_AUTH });
exports.stk = async ({ amount, phone, ref, name }) => {
  const r = await fetch(base + '/payments', {
    method: 'POST', headers: headers(),
    body: JSON.stringify({
      amount, phone_number: phone, channel_id: Number(process.env.PAYHERO_CHANNEL_ID), provider: 'm-pesa',
      external_reference: ref, customer_name: name || 'Customer',
      callback_url: `${process.env.BASE_URL}/webhooks/payhero?token=${process.env.WEBHOOK_SECRET}`
    })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.success === false) throw new Error('PayHero: ' + (d.error_message || d.message || r.status));
  return d; // { success, reference, CheckoutRequestID, status }
};
// Server-side verification: never trust the callback body alone.
exports.status = async reference => {
  const r = await fetch(`${base}/transaction-status?reference=${encodeURIComponent(reference)}`, { headers: headers() });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('PayHero status ' + r.status);
  return d; // { status: SUCCESS|FAILED|QUEUED, amount, provider_reference, ... }
};

// Vercel serverless entrypoint. Long-lived work (WhatsApp polling, order-expiry sweep)
// runs from the cron tick (see /webhooks/cron) instead of in-process timers/workers.
if (!process.env.DATABASE_URL) console.error('DATABASE_URL missing — set env vars in the Vercel project settings');
const app = require('../src/app');
const wa = require('../src/whatsapp');
wa.ensureSchema().catch(e => console.error('schema', e));
wa.ensureWebhook().catch(e => console.error('wa webhook ensure', e.message));
module.exports = app;

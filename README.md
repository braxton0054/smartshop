# SmartShop — WhatsApp commerce for Kenya
Node.js + Neon Postgres + Redis/BullMQ + OpenWA + PayHero + OpenAI. Customer storefront at `/`, admin at `/admin`.

## Deploy on Contabo VPS (Ubuntu)
1. `apt install -y nodejs npm redis-server nginx certbot python3-certbot-nginx` (Node 18+; WhatsApp goes through the OpenWA API — no Chromium/QR).
2. Create a Neon DB; copy its connection string.
3. `cp .env.example .env` and fill everything. `npm i && npm run migrate && npm run seed`.
4. `npm i -g pm2 && pm2 start ecosystem.config.js && pm2 save && pm2 startup`.
5. Connect the OpenWA session in the OpenWA dashboard (status `ready`); `pm2 logs smartshop` should say `WhatsApp connected via OpenWA API`. Incoming messages are polled (plus a webhook when BASE_URL is public).
6. nginx reverse proxy to :3000 + `certbot --nginx -d shop.yourdomain.com`. BASE_URL must be that https URL (PayHero calls `/payheroCallback`; `/webhooks/payhero` also accepted).
7. Log in at BASE_URL with ADMIN_EMAIL/ADMIN_PASSWORD, add categories + products, edit `public/terms.html`.
8. Test with a small real product (KES 10) end to end before launch. Cron `scripts/backup.sh`.

## Deploy on Vercel (serverless)
The Express app runs as a single Vercel Function (`api/index.js` → `src/app.js`); `public/` is served statically. Long-lived work doesn't exist on Vercel — instead WhatsApp messages arrive by webhook, and a cron tick (`GET /webhooks/cron`, see `vercel.json`) force-polls OpenWA once and sweeps expired orders every minute.
1. Import the repo in Vercel. Add every `.env` var from `.env.example`, plus: `QUEUE_ENABLED=0` (no Redis/BullMQ), `CRON_SECRET=<long random>`, `BASE_URL=https://<your-app>.vercel.app`, and a real `JWT_SECRET`/`WEBHOOK_SECRET`.
2. Vercel **Hobby** crons are daily-only, so `vercel.json` intentionally has **no** `crons` array (an every-minute cron fails the deploy on Hobby). Instead `.github/workflows/cron-tick.yml` pings `/webhooks/cron` every 5 minutes for free — set the repo secret `CRON_TICK_URL=https://<domain>/webhooks/cron?token=<CRON_SECRET>` (Settings → Secrets and variables → Actions). On Vercel **Pro** you can instead add `"crons": [{ "path": "/webhooks/cron", "schedule": "* * * * *" }]` to `vercel.json` and drop the workflow.
3. After deploy: update the `terms_url` setting to your Vercel domain, log in, and test a KES 10 order end to end. PayHero callbacks and the OpenWA webhook derive from `BASE_URL` automatically (the webhook re-registers itself on cold starts/cron ticks).
4. Local/VPS mode is unchanged: leave `QUEUE_ENABLED` unset and Redis polling/BullMQ behave as before. `SKIP_WHATSAPP=1` runs the HTTP app without the WhatsApp loop (dev/testing).

## How payments stay safe
- STK push → order `awaiting_payment`, stock reserved 10 min.
- Callback is only a trigger: we re-verify with PayHero's status API, check amount, lock the row, mark paid once (receipt is unique). Duplicate callbacks are ignored.
- No callback? A BullMQ job + 1-minute sweep verifies, then releases the stock.
- Paid after expiry → order goes to `review` (no auto-ship); staff refunds/fulfils.

## Roles
staff: orders, customers, chats · manager: + products, stock, payments · admin: + staff, settings, audit.

## Check before launch
- PayHero field names/status endpoint (`src/payhero.js`) against their current docs.
- OpenWA is an unofficial WhatsApp Web automation: WhatsApp can ban numbers; use a dedicated number, don't spam. Consider WhatsApp Cloud API for scale.
- Have a lawyer review `public/terms.html`.

# SmartShop — WhatsApp commerce for Kenya
Node.js + Neon Postgres + Redis/BullMQ + OpenWA + PayHero + OpenAI. Vanilla JS admin at `/`.

## Deploy on Contabo VPS (Ubuntu)
1. `apt install -y nodejs npm redis-server chromium-browser nginx certbot python3-certbot-nginx` (Node 18+; Chromium needed by OpenWA).
2. Create a Neon DB; copy its connection string.
3. `cp .env.example .env` and fill everything. `npm i && npm run migrate && npm run seed`.
4. `npm i -g pm2 && pm2 start ecosystem.config.js && pm2 save && pm2 startup`.
5. `pm2 logs smartshop` → scan the WhatsApp QR with the shop's phone (Linked devices). Session persists.
6. nginx reverse proxy to :3000 + `certbot --nginx -d shop.yourdomain.com`. BASE_URL must be that https URL (PayHero calls `/webhooks/payhero`).
7. Log in at BASE_URL with ADMIN_EMAIL/ADMIN_PASSWORD, add categories + products, edit `public/terms.html`.
8. Test with a small real product (KES 10) end to end before launch. Cron `scripts/backup.sh`.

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

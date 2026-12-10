# AGENTS.md — SmartShop standing instructions

## Always push to GitHub (user instruction, Dec 10 2026)
After every change set: test first, then commit and `git push origin main` in the same turn — without waiting to be asked again. Verify `git rev-list --left-right --count origin/main...HEAD` is `0 0` and the tree is clean before reporting done. Never commit `.env` or secrets (scan the staged diff; `.env.example` placeholders are fine).

## Project facts
- Repo: https://github.com/braxton0054/smartshop · branch `main`
- Local dev server: `PORT=3001 node src/server.js` (port 3000 on this machine belongs to a different app, `~/Desktop/node-shop-api` — do not kill it). Static UI is served from disk, so CSS/JS changes need no restart; server code changes do.
- Stack: Express + Neon Postgres + OpenWA API (Bearer, webhook + cron poll) + PayHero + OpenCode AI + Contabo S3 (`usc1` endpoint). BullMQ/Redis only for local/VPS mode; Vercel uses `QUEUE_ENABLED=0` + `/webhooks/cron` tick (`.github/workflows/cron-tick.yml`).
- UI: vanilla HTML/CSS/JS in `public/`; design rules in `rules.md` (100-rule + mobile guides + HUD appendix). Cache-bust assets (`?v=N`) and bump the sidebar build badge on every UI change.
- Test servers/scoped tests: boot side instances with `PORT=3100 SKIP_WHATSAPP=1` (+ `QUEUE_ENABLED=0` for serverless simulation) to avoid double-polling the live WhatsApp session.

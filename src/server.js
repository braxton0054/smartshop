require('dotenv').config();
for (const k of ['DATABASE_URL', 'JWT_SECRET', 'WEBHOOK_SECRET', 'OPENCODE_API_KEY', 'PAYHERO_AUTH', 'PAYHERO_CHANNEL_ID', 'BASE_URL'])
  if (!process.env[k]) { console.error('Missing env: ' + k); process.exit(1); }
const express = require('express'), helmet = require('helmet'), cookie = require('cookie-parser'), rate = require('express-rate-limit'), path = require('path');
const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'https:'], styleSrc: ["'self'", "'unsafe-inline'"], scriptSrc: ["'self'"], connectSrc: ["'self'"] } } }));
app.use(express.json({ limit: '200kb' }));
app.use(cookie());
app.use('/api/auth/login', rate({ windowMs: 15 * 60 * 1000, max: 15 }));
app.use('/webhooks', require('./routes/webhooks'));
app.use('/api', require('./routes/api'));
app.use(express.static(path.join(__dirname, '../public')));
app.use((err, req, res, next) => { const s = err.status || 500; if (s >= 500) console.error(err); res.status(s).json({ error: s < 500 ? err.message : 'Server error' }); });
app.listen(process.env.PORT || 3000, () => console.log('SmartShop on :' + (process.env.PORT || 3000)));
require('./queue').start().catch(e => console.error('queue', e));
require('./whatsapp').start().catch(e => console.error('whatsapp', e));
process.on('unhandledRejection', e => console.error('unhandled', e));

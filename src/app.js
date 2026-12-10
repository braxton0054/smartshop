const express = require('express'), helmet = require('helmet'), cookie = require('cookie-parser'), rate = require('express-rate-limit'), path = require('path');
const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'https:'], styleSrc: ["'self'", "'unsafe-inline'"], scriptSrc: ["'self'"], connectSrc: ["'self'"] } } }));
app.use(express.json({ limit: '200kb' }));
app.use(cookie());
app.use('/api/auth/login', rate({ windowMs: 15 * 60 * 1000, max: 15 }));
// Dashboard-configured PayHero callback lives at the root path; rewrite it to the webhooks router.
app.use((req, res, next) => { if (req.path === '/payheroCallback') req.url = '/webhooks/payhero' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''); next(); });
app.use('/webhooks', require('./routes/webhooks'));
app.use('/api', require('./routes/api'));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, '../public/admin.html')));
app.use(express.static(path.join(__dirname, '../public')));
app.use((err, req, res, next) => { const s = err.status || 500; if (s >= 500) console.error(err); res.status(s).json({ error: s < 500 ? err.message : 'Server error' }); });
module.exports = app;

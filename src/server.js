require('dotenv').config();
for (const k of ['DATABASE_URL', 'JWT_SECRET', 'WEBHOOK_SECRET', 'OPENCODE_API_KEY', 'PAYHERO_AUTH', 'PAYHERO_CHANNEL_ID', 'BASE_URL', 'OPENWA_API_URL', 'OPENWA_API_KEY'])
  if (!process.env[k]) { console.error('Missing env: ' + k); process.exit(1); }
const app = require('./app');
app.listen(process.env.PORT || 3000, () => console.log('SmartShop on :' + (process.env.PORT || 3000)));
require('./queue').start().catch(e => console.error('queue', e));
require('./whatsapp').ensureSchema().catch(e => console.error('schema', e));
if (process.env.SKIP_WHATSAPP !== '1') require('./whatsapp').start().catch(e => console.error('whatsapp', e));
process.on('unhandledRejection', e => console.error('unhandled', e));

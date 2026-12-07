require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool } = require('../src/db');
(async () => {
  const email = process.env.ADMIN_EMAIL, pw = process.env.ADMIN_PASSWORD;
  if (!email || !pw || pw.length < 10) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (10+ chars)');
  await pool.query(`insert into staff(name,email,password_hash,role) values('Admin',$1,$2,'admin') on conflict(email) do nothing`, [email, await bcrypt.hash(pw, 12)]);
  const defs = { business_name: 'SmartShop', ai_enabled: 'true', ai_model: process.env.MODEL || 'glm-5.3', ai_prompt: '', delivery_fee: '0', terms_url: (process.env.BASE_URL || '') + '/terms.html', support_phone: '' };
  for (const [k, v] of Object.entries(defs)) await pool.query('insert into settings(key,value) values($1,$2) on conflict do nothing', [k, v]);
  console.log('Seeded admin + settings'); await pool.end();
})().catch(e => { console.error(e); process.exit(1); });

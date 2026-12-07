const { q } = require('./db');
const EventEmitter = require('events');
exports.bus = new EventEmitter();
exports.normPhone = p => {
  let d = String(p || '').replace(/\D/g, '');
  if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1);
  else if (/^[17]\d{8}$/.test(d)) d = '254' + d;
  return /^254[17]\d{8}$/.test(d) ? d : null;
};
exports.audit = (staffId, action, detail) => q('insert into audit_logs(staff_id,action,detail) values($1,$2,$3)', [staffId || null, action, detail || {}]).catch(console.error);
exports.setting = async (k, d = '') => (await q('select value from settings where key=$1', [k])).rows[0]?.value ?? d;
exports.httpError = (status, message) => Object.assign(new Error(message), { status });

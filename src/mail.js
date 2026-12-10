const nodemailer = require('nodemailer');
let t;
const transport = () => t || (t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: +process.env.SMTP_PORT || 465, secure: (+process.env.SMTP_PORT || 465) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }));
exports.sendTo = async (to, subject, text) => {
  if (!process.env.SMTP_HOST || !to) return false;
  await transport().sendMail({ from: process.env.SMTP_USER, to, subject, text });
  return true;
};
exports.notify = async (subject, text) => {
  try { await exports.sendTo(process.env.ADMIN_EMAIL, subject, text); } catch (e) { console.error('mail', e.message); }
};

const nodemailer = require('nodemailer');
let t;
exports.notify = async (subject, text) => {
  if (!process.env.SMTP_HOST || !process.env.ADMIN_EMAIL) return;
  try {
    t = t || nodemailer.createTransport({ host: process.env.SMTP_HOST, port: +process.env.SMTP_PORT || 465, secure: (+process.env.SMTP_PORT || 465) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
    await t.sendMail({ from: process.env.SMTP_USER, to: process.env.ADMIN_EMAIL, subject, text });
  } catch (e) { console.error('mail', e.message); }
};

const nodemailer = require('nodemailer');

// EMAIL_MODE: 'mock' (default for students) or 'real'
const EMAIL_MODE = process.env.EMAIL_MODE || 'mock';

// Support both EMAIL_* and SMTP_* variable names for backward compatibility
const SMTP_HOST = process.env.SMTP_HOST || process.env.EMAIL_HOST;
const SMTP_PORT = process.env.SMTP_PORT || process.env.EMAIL_PORT;
const SMTP_USER = process.env.SMTP_USER || process.env.EMAIL_USER;
const SMTP_PASS = process.env.SMTP_PASS || process.env.EMAIL_PASS;
const SMTP_FROM = process.env.SMTP_FROM || process.env.EMAIL_FROM;

let transporter;
if (EMAIL_MODE === 'real' && SMTP_HOST && SMTP_USER) {
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: false,
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });
} else {
  // Mock transport prints email as JSON to console
  transporter = nodemailer.createTransport({ jsonTransport: true });
}

const DEFAULT_FROM = SMTP_FROM || 'no-reply@taio-app.local';

async function sendMail({ to, subject, text, html }) {
  if (!to) return;
  const mail = {
    from: DEFAULT_FROM,
    to,
    subject: subject || 'Taio App Notification',
    text: text || '',
    html: html || undefined,
  };
  try {
    const info = await transporter.sendMail(mail);
    if (EMAIL_MODE !== 'real') {
      // For mock mode, surface the payload for visibility during development
      // eslint-disable-next-line no-console
      console.log('📧 [MOCK EMAIL]', JSON.stringify(info.message, null, 2));
    }
    return info;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Email send error:', err.message);
  }
}

module.exports = { sendMail };

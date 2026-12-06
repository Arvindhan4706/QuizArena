import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { getRuntimeDataDir } from './env.mjs';
import { logger } from './logger.mjs';

const OUTBOX_FILE = path.join(getRuntimeDataDir(), 'dev-email-outbox.json');

function recordDevOutbox(message) {
  try {
    fs.mkdirSync(path.dirname(OUTBOX_FILE), { recursive: true });
    let entries = [];
    if (fs.existsSync(OUTBOX_FILE)) {
      entries = JSON.parse(fs.readFileSync(OUTBOX_FILE, 'utf8'));
      if (!Array.isArray(entries)) entries = [];
    }
    entries.unshift({
      id: `mail-${Date.now()}`,
      kind: message.kind,
      to: message.to,
      subject: message.subject,
      text: message.text,
      createdAt: new Date().toISOString(),
    });
    fs.writeFileSync(OUTBOX_FILE, JSON.stringify(entries.slice(0, 50), null, 2), 'utf8');
  } catch (err) {
    logger.warn('dev_email_outbox_write_failed', { error: err?.message || String(err) });
  }
}

async function sendViaResend(message) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || 'Andzee <onboarding@resend.dev>';
  if (!apiKey) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
  });
  return res.ok;
}

async function sendViaSmtp(message) {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const from = process.env.SMTP_FROM?.trim() || user;
  if (!host || !user || !pass || !from) return false;

  return new Promise((resolve) => {
    const socket = port === 465 ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
    let settled = false;
    let buffer = '';
    let step = 0;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      try { socket.end(); } catch {}
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 10_000);
    const sendLine = (line) => socket.write(`${line}\r\n`);
    const handleLine = (line) => {
      const code = Number(line.slice(0, 3));
      if (line[3] === '-') return;
      if (step === 0 && code === 220) { step = 1; sendLine(`EHLO ${host}`); }
      else if (step === 1 && code === 250) { step = 2; sendLine('AUTH LOGIN'); }
      else if (step === 2 && code === 334) { step = 3; sendLine(Buffer.from(user).toString('base64')); }
      else if (step === 3 && code === 334) { step = 4; sendLine(Buffer.from(pass).toString('base64')); }
      else if (step === 4 && code === 235) { step = 5; sendLine(`MAIL FROM:<${from}>`); }
      else if (step === 5 && code === 250) { step = 6; sendLine(`RCPT TO:<${message.to}>`); }
      else if (step === 6 && (code === 250 || code === 251)) { step = 7; sendLine('DATA'); }
      else if (step === 7 && code === 354) {
        step = 8;
        socket.write(`From: ${from}\r\nTo: <${message.to}>\r\nSubject: ${message.subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${message.text}\r\n.\r\n`);
      } else if (step === 8 && code === 250) {
        step = 9;
        sendLine('QUIT');
        clearTimeout(timer);
        finish(true);
      } else if (code >= 400) {
        clearTimeout(timer);
        finish(false);
      }
    };
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const l of lines) if (l) handleLine(l);
    });
    socket.on('error', () => { clearTimeout(timer); finish(false); });
  });
}

export async function sendTransactionalEmail(message) {
  if (process.env.RESEND_API_KEY?.trim()) {
    const ok = await sendViaResend(message).catch(() => false);
    if (ok) {
      logger.info('transactional_email_sent', { provider: 'resend', kind: message.kind });
      return { delivered: true, provider: 'resend' };
    }
  }
  if (process.env.SMTP_HOST?.trim()) {
    const ok = await sendViaSmtp(message).catch(() => false);
    if (ok) {
      logger.info('transactional_email_sent', { provider: 'smtp', kind: message.kind });
      return { delivered: true, provider: 'smtp' };
    }
  }
  if (process.env.NODE_ENV !== 'production') {
    recordDevOutbox(message);
  }
  logger.info('transactional_email_outbox', { provider: 'dev_outbox', kind: message.kind });
  return { delivered: true, provider: 'dev_outbox' };
}

export async function sendPasswordResetEmail(to, resetUrl, expiresMinutes) {
  return sendTransactionalEmail({
    kind: 'password_reset',
    to,
    subject: 'Reset your Andzee password',
    text: `You requested a password reset for Andzee.\n\nOpen this link within ${expiresMinutes} minutes:\n${resetUrl}\n\nIf you did not request this, ignore this message.`,
    html: `<p>You requested a password reset for <strong>Andzee</strong>.</p><p><a href="${resetUrl}">Reset Password</a> (valid for ${expiresMinutes} minutes)</p>`,
  });
}

export async function sendVerificationEmail(to, verifyUrl, expiresHours) {
  return sendTransactionalEmail({
    kind: 'email_verification',
    to,
    subject: 'Verify your Andzee email address',
    text: `Welcome to Andzee!\n\nVerify your email within ${expiresHours} hours:\n${verifyUrl}\n`,
    html: `<p>Welcome to <strong>Andzee</strong>!</p><p><a href="${verifyUrl}">Verify Email Address</a> (valid for ${expiresHours} hours)</p>`,
  });
}

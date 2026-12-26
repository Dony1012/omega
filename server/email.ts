import nodemailer from 'nodemailer'
import { environment, hasEmailTransport } from './env.js'

const transport = hasEmailTransport
  ? nodemailer.createTransport({
    host: environment.smtpHost,
    port: environment.smtpPort,
    secure: environment.smtpPort === 465,
    auth: { user: environment.smtpUser, pass: environment.smtpPassword },
  })
  : null

export async function sendAccountEmail(to: string, subject: string, url: string) {
  if (!transport) {
    throw new Error('Email delivery is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM.')
  }
  const safeUrl = new URL(url)
  if (safeUrl.protocol !== 'https:' && safeUrl.hostname !== 'localhost' && safeUrl.hostname !== '127.0.0.1') {
    throw new Error('Refusing to send an account email with a non-HTTPS link.')
  }
  await transport.sendMail({
    from: environment.smtpFrom,
    to,
    subject,
    text: `${subject}\n\nContinue securely: ${safeUrl.toString()}\n\nIf you did not request this, you can ignore this message.`,
  })
}

export async function sendSecurityNotice(to: string, subject: string, text: string) {
  if (!transport) {
    throw new Error('Email delivery is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM.')
  }
  await transport.sendMail({ from: environment.smtpFrom, to, subject, text })
}

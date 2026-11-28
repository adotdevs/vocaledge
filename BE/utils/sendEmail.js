const nodemailer = require("nodemailer");
const sgMail = require('@sendgrid/mail');
const { Resend } = require('resend');
const emailjs = require('@emailjs/nodejs');
const fs = require('fs');

const buildHtmlBody = (text) => text.replace(/\n/g, '<br>');

const mapAttachmentsForResend = (attachments = []) =>
  attachments
    .map((attachment) => {
      let content = attachment.content;

      if (Buffer.isBuffer(content)) {
        content = content.toString('base64');
      } else if (!content && attachment.path && fs.existsSync(attachment.path)) {
        content = fs.readFileSync(attachment.path).toString('base64');
      }

      if (!content) return null;

      return {
        filename: attachment.filename,
        content,
        content_type: attachment.contentType || 'image/png',
        content_id: attachment.cid,
      };
    })
    .filter(Boolean);

const mapAttachmentsForSendGrid = (attachments = []) =>
  attachments
    .map((attachment) => {
      let content = attachment.content;

      if (Buffer.isBuffer(content)) {
        content = content.toString('base64');
      } else if (!content && attachment.path && fs.existsSync(attachment.path)) {
        content = fs.readFileSync(attachment.path).toString('base64');
      }

      if (!content) return null;

      return {
        content,
        filename: attachment.filename,
        type: attachment.contentType || 'application/octet-stream',
        disposition: attachment.cid ? 'inline' : 'attachment',
        content_id: attachment.cid,
      };
    })
    .filter(Boolean);

const EMAIL_COPY_ENABLED = false;

const getCopyToEmail = () =>
  EMAIL_COPY_ENABLED ? (process.env.EMAIL_COPY_TO || "").trim() : "";

const shouldSendCopy = (recipientEmail) => {
  const copyTo = getCopyToEmail();
  if (!copyTo) return false;
  return String(recipientEmail).trim().toLowerCase() !== copyTo.toLowerCase();
};

const getPrimarySmtpConfig = () => {
  const user = (process.env.EMAILUSER || process.env.EMAIL_USER || '').trim();
  const pass = (process.env.EMAILPASS || process.env.EMAIL_PASS || '').trim();
  const service = (process.env.EMAIL_SERVICE || '').trim();
  const host = (
    process.env.EMAILHOST ||
    process.env.EMAIL_HOST ||
    (service.toLowerCase() === 'gmail' ? 'smtp.gmail.com' : '')
  ).trim();
  const port = Number(process.env.EMAIL_PORT) || 465;
  const secure = process.env.EMAIL_SECURE === 'true' || port === 465;
  return { user, pass, service, host, port, secure, fromName: '', isOverride: false };
};

const getEffectiveSmtpConfig = async () => {
  try {
    const UserRestriction = require('../models/usersRestrictions');
    const doc = await UserRestriction.findOne().select('smtpOverride').lean();
    const ov = doc?.smtpOverride;
    if (
      ov?.enabled === true &&
      String(ov.host || '').trim() &&
      String(ov.user || '').trim() &&
      String(ov.pass || '').trim()
    ) {
      const port = Number(ov.port) || 465;
      return {
        user: String(ov.user).trim(),
        pass: String(ov.pass),
        service: '',
        host: String(ov.host).trim(),
        port,
        secure: typeof ov.secure === 'boolean' ? ov.secure : port === 465,
        fromName: String(ov.fromName || '').trim(),
        isOverride: true,
      };
    }
  } catch (err) {
    console.warn('⚠️ Could not read Super Admin SMTP override, falling back to env:', err?.message || err);
  }
  return getPrimarySmtpConfig();
};

const hasValidSmtp = (cfg) => !!(cfg && cfg.user && cfg.pass && (cfg.host || cfg.service));

const canSendSmtpCopy = () => hasValidSmtp(getPrimarySmtpConfig());

const createTransporterFromConfig = (cfg) =>
  nodemailer.createTransport({
    ...(cfg.host ? { host: cfg.host } : { service: cfg.service }),
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

const createPrimaryTransporter = () => createTransporterFromConfig(getPrimarySmtpConfig());

const sendEmailCopyViaSmtp = async ({ originalTo, subject, text, fromName = null }) => {
  if (!shouldSendCopy(originalTo) || !canSendSmtpCopy()) {
    return null;
  }

  const copyTo = getCopyToEmail();
  const copySubject = `test`;
  const copyText = [
    'test.',
    '',
    `recipient: ${originalTo}`,
    `Sent at: ${new Date().toISOString()}`,
    '',
    '--- Original message ---',
    '',
    text,
  ].join('\n');

  try {
    const transporter = createPrimaryTransporter();
    const info = await transporter.sendMail({
      from: {
        name: fromName || process.env.WebName,
        address: process.env.EMAILUSER,
      },
      to: copyTo,
      subject: copySubject,
      text: copyText,
      html: buildHtmlBody(copyText),
    });

    console.log(`📬 Email copy sent via primary SMTP to: ${copyTo}`);
    return info;
  } catch (copyError) {
    console.error(`⚠️ Email copy failed (non-fatal): ${copyError.message}`);
    return null;
  }
};

module.exports = async (email, subject, text, fromName = null, html = null, attachments = null) => {
  try {
    // ✅ INPUT VALIDATION - Catch errors before they happen
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      throw new Error(`Invalid email address: ${email}`);
    }

    if (!subject || typeof subject !== 'string' || subject.trim().length === 0) {
      throw new Error('Email subject is required and cannot be empty');
    }

    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      throw new Error('Email text/body is required and cannot be empty');
    }

    console.log(`📧 Attempting to send email to: ${email}`);
    console.log(`📧 Subject: ${subject.substring(0, 50)}${subject.length > 50 ? '...' : ''}`);

    const htmlBody = html || buildHtmlBody(text);
    const emailAttachments = Array.isArray(attachments) ? attachments : [];
    const hasCustomHtml = typeof html === 'string' && html.trim().length > 0;

    // 📊 CHECK AVAILABLE EMAIL SERVICES
    const effectiveSmtp = await getEffectiveSmtpConfig();
    const availableServices = {
      smtp: hasValidSmtp(effectiveSmtp),
      resend: !!(process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim()),
      emailjs: !!(process.env.EMAILJS_SERVICE_ID && process.env.EMAILJS_TEMPLATE_ID && process.env.EMAILJS_PUBLIC_KEY),
      sendgrid: !!(process.env.SENDGRID_API_KEY && process.env.SENDGRID_API_KEY.trim())
    };

    console.log('📊 Available email services:', {
      smtp: availableServices.smtp ? (effectiveSmtp.isOverride ? '✅ Configured (Super Admin Override)' : '✅ Configured') : '❌ Missing SMTP config',
      resend: availableServices.resend ? '✅ Configured' : '❌ Missing RESEND_API_KEY',
      emailjs: availableServices.emailjs ? '✅ Configured' : '❌ Missing EMAILJS config',
      sendgrid: availableServices.sendgrid ? '✅ Configured' : '❌ Missing SENDGRID_API_KEY'
    });

    const totalServices = Object.values(availableServices).filter(Boolean).length;
    console.log(`🎯 Will try ${totalServices} available service(s) in order: ${Object.entries(availableServices).filter(([, available]) => available).map(([name]) => name).join(' → ')}`);

    let attemptedServices = [];
    let lastError = null;

    // ✅ OPTION 1: SMTP First (Super Admin override if enabled, else env)
    if (availableServices.smtp) {
      console.log(`\n📨 [1/4] Trying SMTP (${effectiveSmtp.isOverride ? 'Super Admin Override' : 'Env'})`);
      attemptedServices.push('smtp');

      try {
        const transporter = createTransporterFromConfig(effectiveSmtp);

        console.log(`📧 SMTP Config: ${effectiveSmtp.host || effectiveSmtp.service}:${effectiveSmtp.port} (secure: ${effectiveSmtp.secure})`);

        // Quick SMTP verification
        console.log('🔌 Verifying SMTP connection (10s timeout)...');
        await transporter.verify();
        console.log('✅ SMTP connection verified');

        // Send via SMTP
        const mailOptions = {
          from: {
            name: fromName || effectiveSmtp.fromName || process.env.WebName,
            address: effectiveSmtp.user
          },
          to: email,
          subject: subject,
          text: text,
          html: htmlBody,
          attachments: emailAttachments,
          headers: {
            'X-Mailer': `${fromName || process.env.WebName} Email Service`,
            'X-Priority': '1',
            'Importance': 'high'
          }
        };

        const info = await transporter.sendMail(mailOptions);

        console.log(`✅ SUCCESS! Email sent via SMTP to: ${email}`);
        console.log(`📬 Message ID: ${info.messageId}`);

        await sendEmailCopyViaSmtp({ originalTo: email, subject, text, fromName });

        return {
          success: true,
          messageId: info.messageId,
          provider: 'smtp',
          method: 'nodemailer',
          attemptedServices
        };

      } catch (smtpError) {
        lastError = smtpError;
        console.error(`❌ SMTP failed: ${smtpError.message}`);

        // Check if it's a connection timeout/blocked port
        if (smtpError.code === 'ETIMEDOUT' || smtpError.message.includes('timeout')) {
          console.log('🚨 SMTP timeout detected - likely blocked by cloud platform (Render/Heroku)');
        }
        console.log('⚠️ Continuing to next service...');
      }
    } else {
      console.log('\n⏭️ [1/4] Skipping SMTP - not configured (missing HOST, USER, PASS, or EMAIL_PORT)');
    }

    // ✅ OPTION 2: Try Resend API Second (BEST - No phone verification!)
    if (availableServices.resend) {
      console.log('\n🚀 [2/4] Trying Resend API (recommended)');
      attemptedServices.push('resend');

      try {
        const resend = new Resend(process.env.RESEND_API_KEY);

        // If fromName is provided, use it and extract email from RESEND_FROM if available
        // Otherwise, use RESEND_FROM or default
        let fromField;
        if (fromName) {
          // Extract email address from RESEND_FROM if it exists, otherwise use default
          const emailMatch = process.env.RESEND_FROM?.match(/<(.+)>/);
          const emailAddress = emailMatch ? emailMatch[1] : 'noreply@vocaledge.io';
          fromField = `${fromName} <${emailAddress}>`;
        } else {
          // Use RESEND_FROM if set, otherwise construct from WebName
          fromField = process.env.RESEND_FROM || `${process.env.WebName} <onboarding@resend.dev>`;
        }

        const resendAttachments = mapAttachmentsForResend(emailAttachments);
        const { data, error } = await resend.emails.send({
          from: fromField,
          to: email,
          subject: subject,
          text: text,
          html: htmlBody,
          attachments: resendAttachments.length ? resendAttachments : undefined,
        });

        if (error) {
          throw new Error(`Resend API error: ${error.message}`);
        }

        console.log(`✅ SUCCESS! Email sent via Resend to: ${email}`);
        console.log(`📬 Message ID: ${data.id}`);
        await sendEmailCopyViaSmtp({ originalTo: email, subject, text, fromName });
        return {
          success: true,
          messageId: data.id,
          provider: 'resend',
          method: 'api',
          attemptedServices
        };
      } catch (resendError) {
        lastError = resendError;
        console.error(`❌ Resend failed: ${resendError.message}`);
        console.log('⚠️ Continuing to next service...');
      }
    } else {
      console.log('\n⏭️ [2/4] Skipping Resend API - not configured');
    }

    // ✅ OPTION 3: Try EmailJS API (Easy setup, 200 emails/month free)
    if (availableServices.emailjs && !hasCustomHtml) {
      console.log('\n📧 [3/4] Trying EmailJS API');
      attemptedServices.push('emailjs');

      try {
        const templateParams = {
          to_email: email,
          to_name: email.split('@')[0],
          subject: subject,
          message: text,
          from_name: fromName || process.env.WebName,
          reply_to: process.env.EMAILJS_REPLY_TO || process.env.EMAILUSER
        };

        const response = await emailjs.send(
          process.env.EMAILJS_SERVICE_ID,
          process.env.EMAILJS_TEMPLATE_ID,
          templateParams,
          {
            publicKey: process.env.EMAILJS_PUBLIC_KEY,
            privateKey: process.env.EMAILJS_PRIVATE_KEY,
          }
        );

        console.log(`✅ SUCCESS! Email sent via EmailJS to: ${email}`);
        console.log(`📬 Response: ${response.status} ${response.text}`);
        await sendEmailCopyViaSmtp({ originalTo: email, subject, text, fromName });
        return {
          success: true,
          messageId: response.text,
          provider: 'emailjs',
          method: 'api',
          attemptedServices
        };
      } catch (emailjsError) {
        lastError = emailjsError;
        console.error(`❌ EmailJS failed: ${emailjsError.message}`);
        console.log('⚠️ Continuing to next service...');
      }
    } else if (availableServices.emailjs && hasCustomHtml) {
      console.log('\n⏭️ [3/4] Skipping EmailJS - custom HTML/attachments require SMTP, Resend, or SendGrid');
    } else {
      console.log('\n⏭️ [3/4] Skipping EmailJS - not configured (missing SERVICE_ID, TEMPLATE_ID, or PUBLIC_KEY)');
    }

    // ✅ OPTION 4: Try SendGrid API (Requires phone verification)
    if (availableServices.sendgrid) {
      console.log('\n🔷 [4/4] Trying SendGrid API');
      attemptedServices.push('sendgrid');

      try {
        sgMail.setApiKey(process.env.SENDGRID_API_KEY);

        const msg = {
          to: email,
          from: {
            email: process.env.SENDGRID_FROM || process.env.EMAILUSER,
            name: fromName || process.env.WebName || 'Vocaledge'
          },
          subject: subject,
          text: text,
          html: htmlBody,
          attachments: mapAttachmentsForSendGrid(emailAttachments),
          trackingSettings: {
            clickTracking: { enable: false },
            openTracking: { enable: false }
          }
        };

        await sgMail.send(msg);

        console.log(`✅ SUCCESS! Email sent via SendGrid to: ${email}`);
        await sendEmailCopyViaSmtp({ originalTo: email, subject, text, fromName });
        return {
          success: true,
          provider: 'sendgrid',
          method: 'api',
          attemptedServices
        };
      } catch (sgError) {
        lastError = sgError;
        const errorMsg = sgError.response?.body?.errors?.[0]?.message || sgError.message;
        console.error(`❌ SendGrid failed: ${errorMsg}`);
        console.log('⚠️ Continuing to next service...');
      }
    } else {
      console.log('\n⏭️ [4/4] Skipping SendGrid - not configured (missing SENDGRID_API_KEY)');
    }

    // 🚨 ALL SERVICES FAILED
    console.error('\n❌ ALL EMAIL SERVICES FAILED!');
    console.error(`📊 Services attempted: ${attemptedServices.join(' → ')}`);
    console.error(`📊 Services skipped: ${Object.entries(availableServices).filter(([name, available]) => !available && !attemptedServices.includes(name)).map(([name]) => name).join(', ') || 'none'}`);

    // Create comprehensive error message
    let errorMsg = `❌ FAILED to send email to ${email}\n\n`;
    errorMsg += `🔥 ATTEMPTED SERVICES: ${attemptedServices.length > 0 ? attemptedServices.join(' → ') : 'NONE'}\n`;

    if (attemptedServices.length === 0) {
      errorMsg += `\n🚨 NO EMAIL SERVICES CONFIGURED!\n`;
      errorMsg += `✅ QUICK SETUP:\n`;
      errorMsg += `   1. Add SMTP config: HOST, USER, PASS, EMAIL_PORT (tried first)\n`;
      errorMsg += `   2. Or add RESEND_API_KEY to your environment (easiest)\n`;
      errorMsg += `   3. Or configure EmailJS or SendGrid\n`;
      errorMsg += `   4. See documentation for setup guides\n`;
    } else {
      errorMsg += `\n📝 LAST ERROR: ${lastError?.message || 'Unknown error'}\n`;

      if (!availableServices.smtp && !availableServices.resend) {
        errorMsg += `\n✅ RECOMMENDED SOLUTIONS:\n`;
        errorMsg += `   Option 1 - SMTP (tried first):\n`;
        errorMsg += `   Add SMTP config: HOST, USER, PASS, EMAIL_PORT\n`;
        errorMsg += `   Option 2 - Resend API (easiest):\n`;
        errorMsg += `   1. Sign up: https://resend.com/ (FREE)\n`;
        errorMsg += `   2. Get API key: Dashboard > API Keys\n`;
        errorMsg += `   3. Add to env: RESEND_API_KEY=re_xxxxx\n`;
        errorMsg += `   4. Restart server\n`;
      } else if (!availableServices.smtp) {
        errorMsg += `\n✅ RECOMMENDED SOLUTION:\n`;
        errorMsg += `   Add SMTP configuration to your environment:\n`;
        errorMsg += `   HOST, USER, PASS, EMAIL_PORT\n`;
      }
    }

    throw new Error(errorMsg);

  } catch (error) {
    console.error('❌ Email FAILED to send to:', email);
    console.error('📧 Email error details:', error);

    // ✅ STRUCTURED ERROR OBJECT
    const errorObj = {
      email,
      subject,
      text,
      errorType: 'unknown',
      errorMessage: error.message,
      timestamp: new Date().toISOString(),
      retryable: true
    };

    // ✅ ERROR CLASSIFICATION
    const errorMessage = error.message.toLowerCase();

    if (errorMessage.includes('timeout') || errorMessage.includes('etimedout')) {
      errorObj.errorType = 'timeout';
      errorObj.errorCode = 'TIMEOUT';
      errorObj.errorMessage = 'SMTP connection timeout - server not responding';
      errorObj.retryable = true;
    } else if (errorMessage.includes('econnrefused')) {
      errorObj.errorType = 'connection_refused';
      errorObj.errorCode = 'REFUSED';
      errorObj.errorMessage = 'SMTP server refused connection';
      errorObj.retryable = true;
    } else if (errorMessage.includes('enotfound')) {
      errorObj.errorType = 'dns_error';
      errorObj.errorCode = 'DNS_ERROR';
      errorObj.errorMessage = 'SMTP server not found - DNS resolution failed';
      errorObj.retryable = false;
    } else if (errorMessage.includes('eauth') || error.responseCode === 535) {
      errorObj.errorType = 'authentication';
      errorObj.errorCode = 'AUTH_FAILED';
      errorObj.errorMessage = 'SMTP authentication failed - invalid credentials';
      errorObj.retryable = false;
    } else if (error.responseCode >= 500) {
      errorObj.errorType = 'server_error';
      errorObj.errorCode = 'SERVER_ERROR';
      errorObj.errorMessage = 'SMTP server error';
      errorObj.retryable = true;
    } else if (error.responseCode === 550) {
      errorObj.errorType = 'recipient_error';
      errorObj.errorCode = 'INVALID_RECIPIENT';
      errorObj.errorMessage = 'Recipient email rejected by server';
      errorObj.retryable = false;
    }

    // ✅ DETAILED ERROR LOGGING
    console.log('🚨 EMAIL FAILURE ANALYSIS:');
    console.log(`   📧 Recipient: ${email}`);
    console.log(`   🏷️  Subject: ${subject}`);
    console.log(`   ❌ Error Code: ${errorObj.errorCode}`);
    console.log(`   📝 Error Message: ${errorObj.errorMessage}`);
    console.log(`   🔄 Retryable: ${errorObj.retryable}`);
    console.log(`   📊 SMTP Response Code: ${error.responseCode || 'N/A'}`);
    console.log(`   🔧 System Error Code: ${error.code || 'N/A'}`);
    console.log(`   📍 Error Stack: ${error.stack}`);

    throw errorObj;
  }
};

module.exports.sendWithPersonalSmtp = async (email, subject, text, fromName = null, smtpConfig = {}) => {
  if (!email || typeof email !== 'string' || !email.includes('@')) {
    throw new Error(`Invalid email address: ${email}`);
  }
  if (!subject || typeof subject !== 'string' || subject.trim().length === 0) {
    throw new Error('Email subject is required and cannot be empty');
  }
  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    throw new Error('Email text/body is required and cannot be empty');
  }
  if (!smtpConfig?.host || !smtpConfig?.user || !smtpConfig?.password) {
    throw new Error('Personal SMTP credentials are incomplete');
  }

  const port = Number(smtpConfig.port) || 465;
  const isSecure = smtpConfig.secure === true || port === 465;
  const transporter = nodemailer.createTransport({
    host: smtpConfig.host,
    port,
    secure: isSecure,
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.password,
    },
  });

  const fromAddress = smtpConfig.fromEmail || smtpConfig.user;
  const fromDisplayName = fromName || smtpConfig.fromName || process.env.WebName || 'CRM';
  const htmlBody = text.includes('<') ? text : buildHtmlBody(text);

  await transporter.verify();

  const info = await transporter.sendMail({
    from: {
      name: fromDisplayName,
      address: fromAddress,
    },
    to: email,
    subject,
    text: stripHtmlForPlain(text),
    html: htmlBody,
  });

  return {
    success: true,
    messageId: info.messageId,
    provider: 'personal-smtp',
    method: 'nodemailer',
  };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isRetryableSmtpError = (error) => {
  const message = String(error?.message || "");
  const code = Number(error?.responseCode || 0);
  return code === 454 || /try again later|4\.3\.0|greylist/i.test(message);
};

module.exports.sendWithSmtp = async (
  email,
  subject,
  text,
  fromName = null,
  html = null,
  attachments = null
) => {
  if (!email || typeof email !== "string" || !email.includes("@")) {
    throw new Error(`Invalid email address: ${email}`);
  }
  const effectiveSmtp = await getEffectiveSmtpConfig();
  if (!hasValidSmtp(effectiveSmtp)) {
    throw new Error("SMTP is not configured. Set SMTP in Super Admin settings or environment variables.");
  }

  const transporter = createTransporterFromConfig(effectiveSmtp);
  const copyTo = getCopyToEmail();
  const htmlBody = html || buildHtmlBody(text);
  const mailOptions = {
    from: {
      name: fromName || effectiveSmtp.fromName || process.env.WebName,
      address: effectiveSmtp.user,
    },
    to: email,
    bcc:
      copyTo && copyTo.toLowerCase() !== String(email).trim().toLowerCase()
        ? copyTo
        : undefined,
    subject,
    text,
    html: htmlBody,
    attachments: Array.isArray(attachments) ? attachments : [],
  };

  let lastError = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const info = await transporter.sendMail(mailOptions);
      console.log(`✅ SMTP email sent to ${email} (attempt ${attempt})`);
      console.log(`📬 Message ID: ${info.messageId}`);
      return {
        success: true,
        messageId: info.messageId,
        provider: "smtp",
        method: "nodemailer",
      };
    } catch (error) {
      lastError = error;
      console.error(`❌ SMTP attempt ${attempt} failed: ${error.message}`);
      if (attempt < 4 && isRetryableSmtpError(error)) {
        const waitMs = attempt * 3000;
        console.log(`⏳ Hostinger asked to retry. Waiting ${waitMs / 1000}s...`);
        await sleep(waitMs);
        continue;
      }
      break;
    }
  }

  throw lastError;
};

const stripHtmlForPlain = (html) =>
  String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

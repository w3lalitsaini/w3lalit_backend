import nodemailer from "nodemailer";

// Lazy-loaded transporter with dynamic configuration
let transporterInstance = null;

function getTransporter() {
  if (transporterInstance) return transporterInstance;

  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = parseInt(process.env.SMTP_PORT || "465", 10);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = process.env.SMTP_USER || "sainilalit2751@gmail.com";
  const pass = process.env.SMTP_PASSWORD ? process.env.SMTP_PASSWORD.replace(/\s+/g, "") : "";

  if (!user || !pass) {
    return null;
  }

  transporterInstance = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 6000,
    tls: {
      rejectUnauthorized: false,
    },
  });

  return transporterInstance;
}

const FROM_EMAIL = process.env.SMTP_FROM_EMAIL || "Lalit Saini <sainilalit2751@gmail.com>";
const OWNER_EMAIL = process.env.NOTIFICATION_EMAIL || "sainilalit2751@gmail.com";

/**
 * Universal Resilient Email Dispatcher:
 * Supports:
 * 1. Google Apps Script Webhook (Port 443 - Bypasses Render Free Tier SMTP Block)
 * 2. Resend API (HTTPS Port 443)
 * 3. Brevo API (HTTPS Port 443)
 * 4. Web3Forms (HTTPS Port 443)
 * 5. Direct SMTP (Fallback with 6s timeout protection)
 */
async function dispatchEmail({ to, replyTo, subject, html, text, fromName, clientData }) {
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL || process.env.GMAIL_WEBHOOK_URL;
  const resendApiKey = process.env.RESEND_API_KEY;
  const brevoApiKey = process.env.BREVO_API_KEY;
  const web3formsKey = process.env.WEB3FORMS_ACCESS_KEY;

  // 1. Google Apps Script Webhook / Custom HTTPS Relay (Port 443 - 100% Render compatible)
  if (webhookUrl) {
    try {
      const resp = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        redirect: "follow",
        body: JSON.stringify({
          to,
          replyTo: replyTo || to,
          subject,
          html,
          text: text || "",
          fromName: fromName || "W3 Lalit Portfolio",
        }),
      });
      const bodyText = await resp.text().catch(() => "");
      const isGoogleLogin = bodyText.includes("accounts.google.com") || bodyText.includes("ServiceLogin");
      let parsedJson = null;
      try {
        parsedJson = JSON.parse(bodyText);
      } catch (_) {}

      const scriptFailed = parsedJson && parsedJson.success === false;

      if (resp.ok && !isGoogleLogin && !scriptFailed) {
        console.log(`✅ [EmailService:Webhook] Delivered to ${to} via Google Apps Script Webhook`);
        return { success: true, provider: "webhook" };
      }
      console.warn(
        `⚠️ [EmailService:Webhook] Failed (HTTP ${resp.status}) for ${to}. ${
          isGoogleLogin
            ? "Google returned a Sign-In page — ensure Web App 'Who has access' is set to 'Anyone' and URL ends with /exec."
            : scriptFailed
            ? `Script error: ${parsedJson.error}`
            : bodyText.slice(0, 200)
        }`
      );
    } catch (err) {
      console.warn(`⚠️ [EmailService:Webhook] Dispatch error:`, err.message);
    }
  }

  // 2. Resend API (HTTPS Port 443)
  if (resendApiKey) {
    try {
      const fromAddress = process.env.RESEND_FROM || "W3 Lalit <onboarding@resend.dev>";
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [to],
          subject,
          html,
          reply_to: replyTo || undefined,
        }),
      });
      if (resp.ok) {
        console.log(`✅ [EmailService:Resend] Delivered to ${to} via Resend API`);
        return { success: true, provider: "resend" };
      }
      const errBody = await resp.text().catch(() => "");
      console.warn(`⚠️ [EmailService:Resend] Failed (HTTP ${resp.status}) for ${to}:`, errBody.slice(0, 200));
    } catch (err) {
      console.warn(`⚠️ [EmailService:Resend] Dispatch error:`, err.message);
    }
  }

  // 3. Brevo API (HTTPS Port 443)
  if (brevoApiKey) {
    try {
      const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoApiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sender: { name: fromName || "Lalit Saini", email: "sainilalit2751@gmail.com" },
          to: [{ email: to }],
          subject,
          htmlContent: html,
          replyTo: replyTo ? { email: replyTo } : undefined,
        }),
      });
      if (resp.ok) {
        console.log(`✅ [EmailService:Brevo] Delivered to ${to} via Brevo API`);
        return { success: true, provider: "brevo" };
      }
    } catch (err) {
      console.warn(`⚠️ [EmailService:Brevo] Dispatch error:`, err.message);
    }
  }

  // 4. Web3Forms (HTTPS Port 443)
  if (web3formsKey) {
    try {
      const resp = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          access_key: web3formsKey,
          subject,
          from_name: fromName || "W3 Lalit Portfolio",
          name: clientData?.name || fromName || "Portfolio Client",
          email: replyTo || to,
          phone: clientData?.phone || "Not provided",
          project_scope: clientData?.niche || "General",
          message: clientData?.message || text || "New submission from W3 Lalit Portfolio",
        }),
      });
      if (resp.ok) {
        console.log(`✅ [EmailService:Web3Forms] Forwarded to ${to} via Web3Forms`);
        return { success: true, provider: "web3forms" };
      }
    } catch (err) {
      console.warn(`⚠️ [EmailService:Web3Forms] Dispatch error:`, err.message);
    }
  }

  // 5. Direct SMTP (Fallback for localhost, VPS, or paid Render tiers)
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("⚠️ [EmailService] No email transport configured (SMTP credentials or HTTPS Webhook missing).");
    return { success: false, reason: "No email transport configured" };
  }

  try {
    const result = await transporter.sendMail({
      from: FROM_EMAIL,
      to,
      replyTo: replyTo || undefined,
      subject,
      html,
    });
    console.log(`✅ [EmailService:SMTP] Delivered to ${to} via SMTP`);
    return { success: true, provider: "smtp", info: result };
  } catch (err) {
    const isTimeout = err.code === "ETIMEDOUT" || err.message?.includes("timeout");
    if (isTimeout) {
      console.warn(`⚠️ [EmailService:SMTP] Connection timed out. Note: Render Free Tier blocks outbound SMTP ports (25, 465, 587). Please set EMAIL_WEBHOOK_URL or RESEND_API_KEY in Render environment variables for instant HTTPS delivery.`);
    } else {
      console.warn(`⚠️ [EmailService:SMTP] Delivery failed:`, err.message);
    }
    return { success: false, error: err.message };
  }
}

function formatWhatsAppLink(phone, clientName, subject) {
  if (!phone) return null;
  const digitsOnly = phone.replace(/[^\d]/g, "");
  if (!digitsOnly) return null;
  const fullDigits = digitsOnly.length === 10 ? `91${digitsOnly}` : digitsOnly;
  const defaultText = `Hi ${clientName}, this is Lalit Saini regarding your project inquiry: "${subject || "Web Development"}".`;
  return `https://wa.me/${fullDigits}?text=${encodeURIComponent(defaultText)}`;
}

function formatTelLink(phone) {
  if (!phone) return null;
  const cleaned = phone.replace(/[^\d+]/g, "");
  return cleaned ? `tel:${cleaned}` : null;
}

/**
 * Send Contact Inquiry Notification to Admin (Lalit Saini) ONLY.
 * No automated confirmation email is sent to the client.
 */
export async function sendContactInquiryNotification(contactData) {
  const { name, email, phone, niche, subject, message } = contactData;
  const formattedDate = new Date().toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const telUrl = formatTelLink(phone);
  const waUrl = formatWhatsAppLink(phone, name, subject);

  const ownerSubject = `⚡ New Lead: ${name} — ${subject || niche || "Project Inquiry"}${phone ? ` (${phone})` : ""}`;
  const ownerHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>New Portfolio Lead</title>
      </head>
      <body style="margin: 0; padding: 28px 14px; background-color: #eef2f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased;">
        <div style="max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08); border: 1px solid #dbe2ef;">
          
          <!-- Top Accent Bar -->
          <div style="height: 4px; background: linear-gradient(90deg, #3b5bdb 0%, #6366f1 50%, #06b6d4 100%);"></div>

          <!-- Executive Header -->
          <div style="background: #0b1120; padding: 24px 26px; color: #ffffff;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="vertical-align: middle;">
                  <span style="font-family: 'Courier New', monospace; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; color: #93c5fd;">[W3LALIT.DEV]</span>
                </td>
                <td style="text-align: right; vertical-align: middle;">
                  <span style="display: inline-block; background: rgba(59, 130, 246, 0.2); border: 1px solid rgba(96, 165, 250, 0.4); color: #60a5fa; font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; padding: 4px 10px; border-radius: 999px;">
                    ● NEW LEAD
                  </span>
                </td>
              </tr>
            </table>
            <h1 style="margin: 14px 0 4px 0; font-size: 22px; font-weight: 800; letter-spacing: -0.02em; color: #ffffff;">
              ${name} sent a project inquiry
            </h1>
            <p style="margin: 0; font-size: 12px; color: #94a3b8;">
              Received on ${formattedDate} • Source: w3lalit.vercel.app
            </p>
          </div>

          <!-- Body -->
          <div style="padding: 24px 26px;">

            <!-- Scope & Subject Summary Strip -->
            <div style="margin-bottom: 18px;">
              <span style="display: inline-block; background: #edf2ff; color: #3b5bdb; border: 1px solid #bac8ff; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;">
                ${niche || "General Inquiry"}
              </span>
              <div style="margin-top: 10px; font-size: 17px; font-weight: 700; color: #0f172a; line-height: 1.35;">
                ${subject || "Portfolio Contact Inquiry"}
              </div>
            </div>

            <!-- Contact Details Card -->
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px 18px; margin-bottom: 20px;">
              <div style="font-size: 10px; font-weight: 700; color: #64748b; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 10px;">
                CLIENT CONTACT DETAILS
              </div>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 6px 0; font-size: 13px; color: #64748b; width: 90px;">Name</td>
                  <td style="padding: 6px 0; font-size: 14px; font-weight: 700; color: #0f172a;">${name}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 13px; color: #64748b;">Email</td>
                  <td style="padding: 6px 0; font-size: 14px;">
                    <a href="mailto:${email}" style="color: #3b5bdb; font-weight: 600; text-decoration: none;">${email}</a>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Phone</td>
                  <td style="padding: 6px 0; font-size: 14px;">
                    ${phone ? `
                      <strong style="color: #0f172a;">${phone}</strong>
                      <div style="margin-top: 6px;">
                        ${telUrl ? `<a href="${telUrl}" style="display: inline-block; background: #e2e8f0; color: #0f172a; padding: 4px 10px; border-radius: 5px; font-size: 12px; font-weight: 600; text-decoration: none; margin-right: 6px;">📞 Call</a>` : ""}
                        ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: #dcfce7; color: #15803d; border: 1px solid #bbf7d0; padding: 4px 10px; border-radius: 5px; font-size: 12px; font-weight: 600; text-decoration: none;">💬 WhatsApp</a>` : ""}
                      </div>
                    ` : `<span style="color: #94a3b8; font-style: italic;">Not provided</span>`}
                  </td>
                </tr>
              </table>
            </div>

            <!-- Message Box -->
            <div style="margin-bottom: 24px;">
              <div style="font-size: 10px; font-weight: 700; color: #64748b; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 8px;">
                PROJECT BRIEF &amp; MESSAGE
              </div>
              <div style="background: #ffffff; border: 1px solid #cbd5e1; border-left: 4px solid #3b5bdb; padding: 16px 18px; border-radius: 8px; font-size: 14px; line-height: 1.65; color: #1e293b; white-space: pre-wrap; word-break: break-word;">${message}</div>
            </div>

            <!-- Action Buttons -->
            <div style="text-align: center; padding-top: 6px;">
              <a href="mailto:${email}?subject=Re: ${encodeURIComponent(subject || "Your project inquiry with W3 Lalit")}" style="display: inline-block; background: #0b1120; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 8px; font-weight: 600; font-size: 13px; margin: 4px;">
                ✉️ Reply via Email
              </a>
              ${waUrl ? `
              <a href="${waUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: #16a34a; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 8px; font-weight: 600; font-size: 13px; margin: 4px;">
                💬 Chat on WhatsApp
              </a>
              ` : ""}
              <a href="https://w3lalit.vercel.app/admin" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: #3b5bdb; color: #ffffff; text-decoration: none; padding: 11px 20px; border-radius: 8px; font-weight: 600; font-size: 13px; margin: 4px;">
                🚀 Admin Portal
              </a>
            </div>

          </div>

          <!-- Footer -->
          <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 24px; text-align: center; font-size: 11px; color: #64748b;">
            W3 Lalit Portfolio • Admin Notification System
          </div>

        </div>
      </body>
      </html>
    `;

  try {
    const ownerRes = await dispatchEmail({
      to: OWNER_EMAIL,
      replyTo: email,
      subject: ownerSubject,
      html: ownerHtml,
      text: `New Lead from ${name} (${email}${phone ? `, ${phone}` : ""}): ${message}`,
      fromName: name || "W3 Lalit Portfolio",
      clientData: contactData,
    });

    if (!ownerRes?.success) {
      console.warn("⚠️ [EmailService] Failed to send admin alert:", ownerRes?.error || ownerRes?.reason);
      return { success: false, error: ownerRes?.error || ownerRes?.reason };
    }

    console.log("✅ [EmailService] Admin inquiry notification delivered to", OWNER_EMAIL);
    return { success: true };
  } catch (err) {
    console.error("❌ [EmailService] Error dispatching admin inquiry email:", err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Send Newsletter Admin Alert to Lalit Saini ONLY
 */
export async function sendNewsletterWelcomeEmail(subscriberEmail) {
  const ownerHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden;">
      <div style="background: #0b1120; padding: 18px 22px; color: #ffffff; border-bottom: 3px solid #3b5bdb;">
        <span style="font-size: 11px; font-weight: 700; color: #93c5fd; letter-spacing: 0.08em;">[W3LALIT.DEV] • SUBSCRIBER ALERT</span>
        <h3 style="margin: 6px 0 0 0; font-size: 18px;">New Newsletter Subscriber</h3>
      </div>
      <div style="padding: 20px 22px; font-size: 14px; color: #1e293b;">
        <p style="margin: 0 0 8px 0;"><strong>Email:</strong> <a href="mailto:${subscriberEmail}" style="color: #3b5bdb; text-decoration: none;">${subscriberEmail}</a></p>
        <p style="margin: 0; color: #64748b; font-size: 12px;">Subscribed on ${new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</p>
      </div>
    </div>
  `;

  try {
    return await dispatchEmail({
      to: OWNER_EMAIL,
      replyTo: subscriberEmail,
      subject: `📬 [New Subscriber] ${subscriberEmail}`,
      html: ownerHtml,
      text: `New newsletter subscriber: ${subscriberEmail}`,
      fromName: "W3 Lalit Portfolio",
    });
  } catch (err) {
    console.error("❌ [EmailService] Newsletter admin alert error:", err.message);
    return { success: false, error: err.message };
  }
}

export function getEmailTransportStatus() {
  if (process.env.EMAIL_WEBHOOK_URL || process.env.GMAIL_WEBHOOK_URL) return "webhook_https";
  if (process.env.RESEND_API_KEY) return "resend_https";
  if (process.env.BREVO_API_KEY) return "brevo_https";
  if (process.env.WEB3FORMS_ACCESS_KEY) return "web3forms_https";
  if (process.env.SMTP_PASSWORD) return "smtp_fallback";
  return "unconfigured";
}

/**
 * Send Admin Security Alert (On Login / Password Change)
 */
export async function sendAdminSecurityAlert(userEmail, meta = {}) {
  const eventTitle = meta.event || "Admin Portal Sign-In Detected";
  const timestamp = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

  const alertHtml = `
    <!DOCTYPE html>
    <html>
    <body style="margin: 0; padding: 24px 12px; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
      <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 12px rgba(0,0,0,0.06);">
        <div style="background: #0f172a; padding: 22px 24px; color: #ffffff; border-bottom: 3px solid #f59e0b;">
          <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #fbbf24; margin-bottom: 6px;">🔒 SECURITY NOTIFICATION</div>
          <h2 style="margin: 0; font-size: 19px; font-weight: 700;">${eventTitle}</h2>
        </div>
        <div style="padding: 22px 24px; color: #1e293b; font-size: 14px; line-height: 1.6;">
          <p style="margin: 0 0 14px 0;">Your W3 Lalit Portfolio Admin Portal recorded an authentication event:</p>
          <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
            <tr><td style="padding: 8px 12px; color: #64748b; width: 110px;"><strong>Account:</strong></td><td style="padding: 8px 12px; color: #0f172a;">${userEmail}</td></tr>
            <tr><td style="padding: 8px 12px; color: #64748b;"><strong>Time:</strong></td><td style="padding: 8px 12px; color: #0f172a;">${timestamp}</td></tr>
            ${meta.ip ? `<tr><td style="padding: 8px 12px; color: #64748b;"><strong>IP Address:</strong></td><td style="padding: 8px 12px; color: #0f172a;">${meta.ip}</td></tr>` : ""}
            ${meta.userAgent ? `<tr><td style="padding: 8px 12px; color: #64748b;"><strong>Device:</strong></td><td style="padding: 8px 12px; color: #475569; font-size: 12px;">${meta.userAgent}</td></tr>` : ""}
          </table>
          <p style="margin: 16px 0 0 0; font-size: 12px; color: #64748b;">If this was you, no action is needed. If not, change your admin password immediately.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    return await dispatchEmail({
      to: OWNER_EMAIL,
      subject: `🔒 [Security] ${eventTitle} — W3 Lalit Admin`,
      html: alertHtml,
      text: `${eventTitle} for ${userEmail} at ${timestamp} from IP ${meta.ip || "unknown"}`,
      fromName: "W3 Lalit Security",
    });
  } catch (err) {
    console.warn("⚠️ [EmailService] Security alert email failed:", err.message);
    return { success: false, error: err.message };
  }
}

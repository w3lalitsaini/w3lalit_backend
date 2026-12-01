/**
 * W3 LALIT PORTFOLIO — WHATSAPP NOTIFICATION SERVICE
 * Supports:
 * 1. Official Meta WhatsApp Cloud API (Primary — Owner Alerts + Client Confirmations)
 * 2. CallMeBot HTTPS API (Fallback — Owner Alerts)
 */

function normalizeWhatsAppNumber(rawPhone) {
  if (!rawPhone) return null;
  const digits = String(rawPhone).replace(/[^\d]/g, "");
  if (!digits || digits.length < 10) return null;
  // Default 10-digit Indian mobile numbers to country code 91
  return digits.length === 10 ? `91${digits}` : digits;
}

export function getWhatsAppTransportStatus() {
  if (process.env.META_WHATSAPP_TOKEN && process.env.META_WHATSAPP_PHONE_ID) {
    return "meta_cloud_api";
  }
  if (process.env.CALLMEBOT_APIKEY) {
    return "callmebot";
  }
  return "unconfigured";
}

async function sendViaMetaCloudApi({ to, type = "text", text, templateName, templateLang = "en_US", templateParams = [] }) {
  const token = process.env.META_WHATSAPP_TOKEN;
  const phoneNumberId = process.env.META_WHATSAPP_PHONE_ID;

  if (!token || !phoneNumberId || !to) {
    return { success: false, reason: "Meta WhatsApp Cloud API not configured" };
  }

  const endpoint = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;

  const payload =
    type === "template" && templateName
      ? {
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: templateName,
            language: { code: templateLang },
            ...(templateParams.length > 0
              ? {
                  components: [
                    {
                      type: "body",
                      parameters: templateParams.map((val) => ({
                        type: "text",
                        text: String(val).slice(0, 1000),
                      })),
                    },
                  ],
                }
              : {}),
          },
        }
      : {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "text",
          text: { preview_url: false, body: text },
        };

  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data.messages?.[0]?.id) {
      console.log(`✅ [WhatsApp:Meta] Message delivered to +${to} (ID: ${data.messages[0].id})`);
      return { success: true, provider: "meta", messageId: data.messages[0].id };
    }

    const errMsg = data?.error?.message || `HTTP ${resp.status}`;
    console.warn(`⚠️ [WhatsApp:Meta] Failed for +${to}:`, errMsg);
    return { success: false, error: errMsg };
  } catch (err) {
    console.warn("⚠️ [WhatsApp:Meta] Request error:", err.message);
    return { success: false, error: err.message };
  }
}

async function sendViaCallMeBot(text) {
  const apiKey = process.env.CALLMEBOT_APIKEY;
  const phone = normalizeWhatsAppNumber(process.env.CALLMEBOT_PHONE || "919887374746");

  if (!apiKey || !phone) {
    return { success: false, reason: "CALLMEBOT_APIKEY not configured" };
  }

  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apiKey)}`;

  try {
    const resp = await fetch(url, { method: "GET" });
    const body = await resp.text().catch(() => "");

    if (resp.ok && !body.toLowerCase().includes("error")) {
      console.log(`✅ [WhatsApp:CallMeBot] Lead alert delivered to +${phone}`);
      return { success: true, provider: "callmebot" };
    }

    console.warn(`⚠️ [WhatsApp:CallMeBot] Failed (HTTP ${resp.status}):`, body.slice(0, 200));
    return { success: false, error: body || `HTTP ${resp.status}` };
  } catch (err) {
    console.warn("⚠️ [WhatsApp:CallMeBot] Request error:", err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Dispatch WhatsApp Lead Alert to Owner (+ Client Template Confirmation if configured)
 */
export async function sendWhatsAppLeadAlert(contactData) {
  const { name, email, phone: clientPhoneRaw, niche, subject, message } = contactData;

  const ownerPhone = normalizeWhatsAppNumber(process.env.META_WHATSAPP_OWNER_PHONE || process.env.CALLMEBOT_PHONE || "919887374746");
  const hasMeta = Boolean(process.env.META_WHATSAPP_TOKEN && process.env.META_WHATSAPP_PHONE_ID);

  const alertLines = [
    "⚡ *New W3Lalit Portfolio Lead*",
    "",
    `👤 *Name:* ${name || "N/A"}`,
    `📧 *Email:* ${email || "N/A"}`,
    clientPhoneRaw ? `📞 *Phone:* ${clientPhoneRaw}` : null,
    `🧩 *Scope:* ${niche || "General"}`,
    `📝 *Subject:* ${subject || "Inquiry"}`,
    "",
    `💬 *Message:*`,
    (message || "").slice(0, 600),
  ].filter((line) => line !== null);

  const alertText = alertLines.join("\n");

  if (hasMeta) {
    const ownerTemplate = process.env.META_WHATSAPP_OWNER_TEMPLATE;
    const ownerLang = process.env.META_WHATSAPP_TEMPLATE_LANG || "en_US";

    // 1. Owner Notification via Meta Cloud API
    const ownerResult = ownerTemplate
      ? await sendViaMetaCloudApi({
          to: ownerPhone,
          type: "template",
          templateName: ownerTemplate,
          templateLang: ownerLang,
          templateParams: [
            name || "Client",
            email || "N/A",
            clientPhoneRaw || "Not provided",
            `${niche || "General"} — ${subject || "Inquiry"}`,
          ],
        })
      : await sendViaMetaCloudApi({
          to: ownerPhone,
          type: "text",
          text: alertText,
        });

    // 2. Automated Client WhatsApp Confirmation (if client provided phone & template is configured)
    const clientPhone = normalizeWhatsAppNumber(clientPhoneRaw);
    const clientTemplate = process.env.META_WHATSAPP_CLIENT_TEMPLATE;
    if (clientPhone && clientTemplate) {
      await sendViaMetaCloudApi({
        to: clientPhone,
        type: "template",
        templateName: clientTemplate,
        templateLang: ownerLang,
        templateParams: [name || "there", subject || niche || "your project"],
      });
    }

    return ownerResult;
  }

  // Fallback to CallMeBot if Meta is not configured
  return await sendViaCallMeBot(alertText);
}

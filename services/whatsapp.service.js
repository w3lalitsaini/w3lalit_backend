/**
 * W3 LALIT PORTFOLIO — WHATSAPP NOTIFICATION SERVICE (CallMeBot HTTPS API)
 * Sends instant WhatsApp lead alerts to the owner on contact form submissions.
 * Works over HTTPS (Port 443) — 100% compatible with Render Free Tier.
 */

export async function sendWhatsAppLeadAlert(contactData) {
  const apiKey = process.env.CALLMEBOT_APIKEY;
  const phone = (process.env.CALLMEBOT_PHONE || "919887374746").replace(/[^\d]/g, "");

  if (!apiKey || !phone) {
    return { success: false, reason: "CALLMEBOT_APIKEY not configured" };
  }

  const { name, email, phone: clientPhone, niche, subject, message } = contactData;

  const lines = [
    "⚡ *New W3Lalit Portfolio Lead*",
    "",
    `👤 *Name:* ${name || "N/A"}`,
    `📧 *Email:* ${email || "N/A"}`,
    clientPhone ? `📞 *Phone:* ${clientPhone}` : null,
    `🧩 *Scope:* ${niche || "General"}`,
    `📝 *Subject:* ${subject || "Inquiry"}`,
    "",
    `💬 *Message:*`,
    (message || "").slice(0, 600),
  ].filter((line) => line !== null);

  const text = lines.join("\n");
  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apiKey)}`;

  try {
    const resp = await fetch(url, { method: "GET" });
    const body = await resp.text().catch(() => "");

    if (resp.ok && !body.toLowerCase().includes("error")) {
      console.log(`✅ [WhatsAppService] Lead alert delivered to +${phone} via CallMeBot`);
      return { success: true };
    }

    console.warn(`⚠️ [WhatsAppService] CallMeBot failed (HTTP ${resp.status}):`, body.slice(0, 200));
    return { success: false, error: body || `HTTP ${resp.status}` };
  } catch (err) {
    console.warn("⚠️ [WhatsAppService] Request error:", err.message);
    return { success: false, error: err.message };
  }
}

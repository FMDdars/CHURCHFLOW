export type ChurchFlowEmailTemplateInput = {
  heading: string;
  intro?: string;
  contentHtml: string;
  preheader?: string;
};

export function escapeChurchFlowEmailHtml(value: string): string {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char] || char));
}

export function churchFlowPlainTextToHtml(value: string): string {
  const normalized = String(value || "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";
  return normalized.split(/\n\s*\n/g).map((paragraph) => {
    const content = paragraph.split("\n").map(escapeChurchFlowEmailHtml).join("<br>");
    return '<p style="margin:0 0 16px;line-height:1.7;color:#243247;font-size:15px">' + content + "</p>";
  }).join("");
}

/** Shared, table-based, inline-styled layout for every ChurchFlow email. */
export function renderChurchFlowEmail(input: ChurchFlowEmailTemplateInput): string {
  const heading = escapeChurchFlowEmailHtml(input.heading || "ChurchFlow notification");
  const intro = input.intro
    ? '<p style="margin:12px 0 20px;color:#52647a;font-size:15px;line-height:1.65">' + escapeChurchFlowEmailHtml(input.intro) + "</p>"
    : "";
  const preheader = input.preheader
    ? '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">' + escapeChurchFlowEmailHtml(input.preheader) + "</div>"
    : "";
  const logo = "https://fmddars.github.io/CHURCHFLOW/assets/churchflow-wordmark.svg";
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + heading + '</title></head>' +
    '<body style="margin:0;padding:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;color:#172033">' + preheader +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f4f6fb"><tr><td align="center" style="padding:28px 14px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e7ebf2;border-radius:14px;border-collapse:separate">' +
    '<tr><td align="center" style="padding:30px 28px 14px"><img data-churchflow-email-brand="true" src="' + logo + '" width="260" height="28" alt="ChurchFlow" style="display:block;width:260px;height:auto;max-width:100%;border:0;outline:none;text-decoration:none"></td></tr>' +
    '<tr><td style="padding:12px 36px 34px"><h1 style="margin:0;color:#172033;font-size:23px;line-height:1.3;font-weight:700">' + heading + "</h1>" + intro +
    '<div style="font-size:15px;line-height:1.7;color:#243247">' + (input.contentHtml || "") + "</div>" +
    '<div style="margin-top:28px;padding-top:18px;border-top:1px solid #e8edf4;color:#64748b;font-size:12px;line-height:1.8">ChurchFlow · Made for Church Presentations<br><a href="https://fmddars.github.io/CHURCHFLOW/" style="color:#2563eb;text-decoration:underline">ChurchFlow website</a> · <a href="https://fmddars.github.io/CHURCHFLOW/support/" style="color:#2563eb;text-decoration:underline">Visit the Support Centre</a><br><span style="display:inline-block;margin:12px 8px 0 0;vertical-align:middle">Follow ChurchFlow</span><a href="https://www.youtube.com/@ChurchFlow-2027" aria-label="ChurchFlow on YouTube" title="YouTube" style="display:inline-block;vertical-align:middle;width:32px;height:32px;line-height:32px;text-align:center;border-radius:7px;background:#ff0033;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;margin:8px 7px 0 0"><span role="img" aria-label="YouTube">▶</span></a><a href="https://www.instagram.com/churchflow.ing.ng/" aria-label="ChurchFlow on Instagram" title="Instagram" style="display:inline-block;vertical-align:middle;width:32px;height:32px;line-height:32px;text-align:center;border-radius:7px;background:#c13584;color:#ffffff;text-decoration:none;margin:8px 7px 0 0"><img src="https://fmddars.github.io/CHURCHFLOW/assets/instagram-icon.svg" width="18" height="18" alt="Instagram" style="display:inline-block;width:18px;height:18px;vertical-align:middle;border:0"></a><br>Need help? Contact <a href="mailto:support.churchflow@gmail.com" style="color:#2563eb;text-decoration:underline">ChurchFlow Support</a>.</div>' +
    "</td></tr></table></td></tr></table></body></html>";
}

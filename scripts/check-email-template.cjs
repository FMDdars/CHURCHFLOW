const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const template = read("supabase/functions/_shared/email-template.ts");
const delivery = read("supabase/functions/_shared/email-delivery.ts");
const auth = read("supabase/functions/auth-send-email/index.ts");
const gmail = read("supabase/functions/gmail-send/index.ts");
const admin = read("supabase/functions/churchflow-admin/index.ts");
const adminSource = admin;
const website = read("website/index.html");
const account = read("website/account.js");
const instagramIcon = read("website/assets/instagram-icon.svg");

const transactionalFunctions = [
  "supabase/functions/churchflow-admin/index.ts",
  "supabase/functions/support-intake/index.ts",
  "supabase/functions/team-accounts/index.ts",
];

function assert(condition, message) {
  if (!condition) throw new Error("Email template acceptance failed: " + message);
}

assert(template.includes("export function renderChurchFlowEmail"), "shared template renderer must be exported");
assert(template.includes("data-churchflow-email-brand"), "shared template must include the ChurchFlow brand marker");
assert(template.includes("assets/churchflow-wordmark.svg"), "shared email template must use the exact website wordmark asset");
assert(template.includes('width="260" height="28" alt="ChurchFlow"'), "email header must display the website wordmark at a responsive horizontal size");
assert(!template.includes("churchflow-email-monogram-v2.png"), "transactional emails must not use the old app monogram");
assert(template.includes('role="presentation"'), "shared template must use email-client-friendly presentation tables");
assert(template.includes("#f4f6fb") && template.includes("#ffffff"), "shared template must preserve the Supabase-style neutral background and white email card");
assert(template.includes("escapeChurchFlowEmailHtml"), "dynamic text must be HTML-escaped");
assert(template.includes('href="https://fmddars.github.io/CHURCHFLOW/"') && template.includes(">ChurchFlow website</a>"), "every transactional email must link to the main ChurchFlow website");
assert(template.includes('href="https://fmddars.github.io/CHURCHFLOW/support/"') && template.includes(">Visit the Support Centre</a>"), "every transactional email must link directly to the Support Centre");
assert(template.includes('href="https://www.youtube.com/@ChurchFlow-2027"') && template.includes('aria-label="ChurchFlow on YouTube"') && template.includes('role="img" aria-label="YouTube">▶</span>'), "every transactional email must use an accessible YouTube icon link");
assert(template.includes('href="https://www.instagram.com/churchflow.ing.ng/"') && template.includes('aria-label="ChurchFlow on Instagram"') && template.includes("assets/instagram-icon.svg") && template.includes('alt="Instagram"') && !template.includes(">◎</span>"), "every transactional email must use the official Instagram camera icon asset");
assert(instagramIcon.includes("<svg") && instagramIcon.includes("stroke=\"#ffffff\"") && instagramIcon.includes('<circle cx="12" cy="12"'), "Instagram camera icon asset must contain the recognizable camera outline, lens and flash");
assert(account.includes("daysRemaining <= 10"), "account dashboard must show the Pro expiry notice during the final ten days");
assert(account.includes('action.textContent = plan.id === renewablePlanId ? "Renew subscription" : "Choose plan";'), "only the currently subscribed plan must show Renew subscription");
assert(account.includes('let renewablePlanId = null;'), "account dashboard must track the specific renewable plan ID");
assert(account.includes('renewablePlanId = entitlementData?.plan_id && entitlementData.plan_id !== "lifetime" && entitlementData.expires_at ? entitlementData.plan_id : null;'), "personal subscriptions must renew only their current plan");
assert(account.includes('renewablePlanId = teamState.team.planId && teamState.team.planId !== "lifetime" ? teamState.team.planId : null;'), "team owners must renew only their current team plan");
assert(!account.includes("hasPersonalProSubscription"), "the old global renewal flag must not enable renewal on every plan");
assert(account.includes('entitlementData.plan_id !== "lifetime" && entitlementData.expires_at'), "lifetime Pro grants must not be presented as subscriptions that need renewal");
assert(account.includes('teamState.team?.role === "owner" && teamState.team.subscriptionActive && teamState.team.expiresAt'), "team subscription owners must also see renewal actions when their team subscription is active");
assert(account.includes("Your Pro subscription expires in ") && account.includes('daysRemaining === 1 ? " day. " : " days. "') && account.includes("Renew your subscription below"), "ten-day dashboard notice must show the rounded-up days remaining and direct subscribers to renewal");
assert(adminSource.includes('const accountUrl = "https://fmddars.github.io/CHURCHFLOW/account/";') && adminSource.includes("Use this exact URL; do not substitute another domain."), "complimentary Pro grant email must receive the official account-page URL as a confirmed fact");
assert(adminSource.includes("replace(/https?:\\/\\/(?:www\\.)?app\\.churchflow\\.com") && adminSource.includes("replace(/app\\.churchflow\\.com/gi, accountUrl)"), "AI-composed admin emails must normalize the incorrect app.churchflow.com URL");
assert(delivery.includes('from "./email-template.ts"'), "transactional delivery must use the shared template");
assert(gmail.includes('from "../_shared/email-template.ts"'), "automated Gmail sender must use the shared Supabase email template");
assert(gmail.includes("renderChurchFlowEmail({ heading: subject, preheader: subject, contentHtml: suppliedHtml })"), "automated sender must wrap untemplated HTML in the shared template");
assert(!gmail.includes("multipart/related") && !gmail.includes("Content-ID: <churchflow-logo>") && !gmail.includes("Content-Disposition: inline"), "automated sender must not create a logo MIME attachment");
assert(gmail.includes("Content-Type: multipart/alternative; boundary="), "automated sender must use multipart/alternative MIME");
assert(gmail.includes("Content-Type: text/plain; charset=UTF-8") && gmail.includes("Content-Type: text/html; charset=UTF-8"), "automated sender must include plain-text and branded HTML alternatives");
assert(gmail.includes("Content-Transfer-Encoding: base64") && gmail.includes('"Date: " + new Date().toUTCString()'), "automated sender must safely encode MIME parts and include a Date header");
assert(gmail.includes("htmlToPlainText(html)") && delivery.includes("body: JSON.stringify({ to, subject, text, html, reply_to: replyTo })"), "Gmail delivery must include a plain-text alternative");
assert(gmail.includes("display:none") && gmail.includes("Hidden preheaders are HTML-only"), "plain-text conversion must omit the hidden HTML preheader");
assert(delivery.includes("churchFlowEmailHtml(text, subject)"), "transactional email subject must become the template heading");
assert(!delivery.includes("RESEND_API_KEY") && !delivery.includes("api.resend.com"), "Resend must remain disabled; Gmail and Mailjet only");
assert(admin.includes('const subject = "ChurchFlow account access update";') && admin.includes('"Update: " + input.actionLabel + "."') && !admin.includes("The account action is applied only after this notice is accepted."), "account notices must use a neutral, accurate subject and clear action wording");
assert(auth.includes('from "../_shared/email-template.ts"'), "Supabase Auth emails must use the shared template");
assert(auth.includes('from "../_shared/email-delivery.ts"'), "Auth hook must use shared Gmail-first/Mailjet-backup delivery");
assert(auth.includes("sendChurchFlowTransactionalEmail({"), "Auth hook must dispatch through shared transactional delivery");
assert(auth.includes("renderChurchFlowEmail({ heading, intro, contentHtml, preheader: intro })"), "Auth email actions must be wrapped in the shared template");
assert(auth.includes('"https://fmddars.github.io/CHURCHFLOW/account/"'), "Auth email fallback must return users to the GitHub Pages account page");
assert(!auth.includes("fmddars.github.io/CHURCHFLOW/website/account.html"), "Auth email fallback must not use the retired GitHub Pages website path");
assert(website.includes('href="https://www.youtube.com/@ChurchFlow-2027"') && website.includes('aria-label="ChurchFlow on YouTube"') && website.includes('class="footer-social-link footer-social-youtube"'), "website footer must show an accessible YouTube icon link");
assert(website.includes('href="https://www.instagram.com/churchflow.ing.ng/"') && website.includes('aria-label="ChurchFlow on Instagram"') && website.includes('class="footer-social-link footer-social-instagram"'), "website footer must show an accessible Instagram icon link");
assert(!website.includes(">YouTube</a>") && !website.includes(">Instagram</a>"), "website footer must not show text-only social links");
for (const file of transactionalFunctions) {
  assert(read(file).includes('../_shared/email-delivery.ts'), file + " must route through shared transactional delivery");
}
console.log("ChurchFlow unified email template checks passed.");

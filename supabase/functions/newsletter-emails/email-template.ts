// Server email markup is deliberately independent of Angular/Tailwind: mail
// clients require table layouts and inline styles. No browser styles are added.
export interface NewsletterEmail {
  locale: 'en' | 'ar';
  subject: string;
  body: string;
  ctaLabel: string;
  /** Absolute HTTPS URL, already validated by the worker. */
  ctaUrl: string | null;
  /** Absolute HTTPS URL of a Tawakkul storage image, already validated by the worker. */
  imageUrl: string | null;
  unsubscribeUrl: string;
  siteUrl: string;
}

const copy = {
  en: {
    reason:
      'You are receiving this email because you subscribed to the Tawakkul Modest newsletter.',
    unsubscribe: 'Unsubscribe',
    visit: 'Visit Tawakkul',
  },
  ar: {
    reason: 'تصلك هذه الرسالة لأنك اشتركت في النشرة البريدية لتوكّل.',
    unsubscribe: 'إلغاء الاشتراك',
    visit: 'زيارة توكّل',
  },
};

function escape(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );
}

export function renderNewsletterEmail(email: NewsletterEmail): {
  subject: string;
  html: string;
  text: string;
} {
  const t = copy[email.locale];
  const rtl = email.locale === 'ar';
  const paragraphs = email.body
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const bodyHtml = paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px">${escape(paragraph).replace(/\r?\n/g, '<br>')}</p>`,
    )
    .join('');
  const button =
    email.ctaUrl && email.ctaLabel
      ? `<p style="margin:28px 0 0"><a href="${escape(email.ctaUrl)}" style="display:inline-block;background:#801e3e;color:#ffffff;padding:14px 24px;text-decoration:none;font-size:13px;letter-spacing:2px;text-transform:uppercase">${escape(email.ctaLabel)}</a></p>`
      : '';
  const image = email.imageUrl
    ? `<tr><td style="padding:0"><img src="${escape(email.imageUrl)}" alt="" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>`
    : '';
  const text = [
    'TAWAKKUL MODEST — MODESTY, EVERYWHERE.',
    email.subject,
    ...paragraphs,
    email.ctaUrl && email.ctaLabel ? `${email.ctaLabel}: ${email.ctaUrl}` : '',
    `${t.visit}: ${email.siteUrl}`,
    t.reason,
    `${t.unsubscribe}: ${email.unsubscribeUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const html = `<!doctype html><html lang="${email.locale}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(email.subject)}</title></head>
<body style="margin:0;background:#faf8f9;color:#0e0e0f;font-family:Arial,sans-serif;font-size:15px;line-height:1.7"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 8px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e9e6e7">
<tr><td style="padding:32px 24px;background:#801e3e;color:#ffffff;text-align:center"><a href="${escape(email.siteUrl)}" style="color:#ffffff;text-decoration:none"><p style="margin:0;font-size:30px;font-family:Georgia,serif;letter-spacing:4px">TAWAKKUL</p><p style="margin:8px 0 0;font-size:11px;letter-spacing:3px">MODESTY, EVERYWHERE.</p></a></td></tr>
${image}
<tr><td style="padding:32px 24px;text-align:${rtl ? 'right' : 'left'}"><h1 style="margin:0 0 20px;font-family:Georgia,serif;font-size:28px;line-height:1.3;font-weight:400;color:#801e3e">${escape(email.subject)}</h1>${bodyHtml}${button}</td></tr>
<tr><td style="padding:20px 24px;border-top:1px solid #e9e6e7;font-size:12px;color:#636369;text-align:center">${escape(t.reason)}<br><a href="${escape(email.unsubscribeUrl)}" style="color:#636369;text-decoration:underline">${escape(t.unsubscribe)}</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject: email.subject, html, text };
}

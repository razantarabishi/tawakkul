// Server email markup is deliberately independent of Angular/Tailwind: mail
// clients require table layouts and inline styles. No browser styles are added.
export interface EmailOrder {
  id: string;
  reference: number;
  created_at: string;
  contact: Record<string, string>;
  quote: {
    subtotal: number;
    shipping: number;
    discount: number;
    total: number;
    currency: string;
    code: string;
  };
  method: string;
  items: {
    product_name: Record<string, string>;
    color_name: string;
    size_name: string;
    quantity: number;
    unit_price: number;
    currency: string;
    measurements: Record<string, number> | null;
    customer_notes: string;
  }[];
}

const copy = {
  en: {
    customerTitle: 'Thank you for your order',
    managerTitle: 'New customer order',
    customerIntro: 'We have received your order request. Here is your order summary.',
    managerIntro:
      'A customer has placed an order request. Review the items, sizing and delivery details below before confirming fulfillment.',
    order: 'Order',
    items: 'Order summary',
    product: 'Product',
    qty: 'Qty',
    unit: 'Unit price',
    amount: 'Amount',
    subtotal: 'Subtotal',
    shipping: 'Shipping',
    discount: 'Discount',
    total: 'Total',
    details: 'Customer & delivery details',
    name: 'Customer',
    email: 'Email',
    phone: 'Phone',
    address: 'Delivery address',
    notes: 'Delivery instructions',
    payment: 'Payment status',
    unpaid: 'Not collected',
    footer:
      'This confirms receipt of an order request. Availability and fulfillment require confirmation by Tawakkul. No payment has been collected by this website.',
    action: 'Review order in Admin',
    variant: 'Color / Size',
    measurements: 'Custom measurements',
    itemNotes: 'Item notes',
    height: 'Height (cm)',
    weight: 'Weight (kg)',
    bust: 'Bust (cm)',
    waist: 'Waist (cm)',
    hips: 'Hips (cm)',
    shoulder: 'Shoulder (cm)',
    sleeve: 'Sleeve (cm)',
    length: 'Length (cm)',
  },
  ar: {
    customerTitle: 'شكراً لطلبك',
    managerTitle: 'طلب جديد من أحد الزبائن',
    customerIntro: 'استلمنا طلبك. إليك ملخّص المنتجات وتفاصيل التوصيل.',
    managerIntro:
      'أرسل أحد الزبائن طلباً جديداً. يرجى مراجعة المنتجات والمقاسات وتفاصيل التوصيل أدناه قبل تأكيد التجهيز.',
    order: 'الطلب',
    items: 'ملخّص الطلب',
    product: 'المنتج',
    qty: 'الكمية',
    unit: 'سعر الوحدة',
    amount: 'المبلغ',
    subtotal: 'المجموع الفرعي',
    shipping: 'التوصيل',
    discount: 'الخصم',
    total: 'المجموع',
    details: 'تفاصيل الزبون والتوصيل',
    name: 'الزبون',
    email: 'البريد الإلكتروني',
    phone: 'الهاتف',
    address: 'عنوان التوصيل',
    notes: 'تعليمات التوصيل',
    payment: 'حالة الدفع',
    unpaid: 'لم يتم التحصيل',
    footer:
      'هذه الرسالة تؤكّد استلام الطلب. يخضع توفّر المنتجات وتجهيزها لتأكيد توكّل. لم يتم تحصيل أي دفعة عبر الموقع.',
    action: 'مراجعة الطلب في لوحة الإدارة',
    variant: 'اللون / المقاس',
    measurements: 'المقاسات الخاصة',
    itemNotes: 'ملاحظات المنتج',
    height: 'الطول (سم)',
    weight: 'الوزن (كغ)',
    bust: 'الصدر (سم)',
    waist: 'الخصر (سم)',
    hips: 'الورك (سم)',
    shoulder: 'الكتف (سم)',
    sleeve: 'الكم (سم)',
    length: 'طول القطعة (سم)',
  },
};

function escape(value: string | number): string {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );
}

export function renderOrderEmail(
  order: EmailOrder,
  audience: 'customer' | 'manager',
  siteUrl: string,
): { subject: string; html: string; text: string } {
  const lang = order.contact['locale'] === 'ar' ? 'ar' : 'en';
  const t = copy[lang];
  const manager = audience === 'manager';
  const title = manager ? t.managerTitle : t.customerTitle;
  const intro = manager ? t.managerIntro : t.customerIntro;
  const money = (value: number, currency = order.quote.currency) =>
    new Intl.NumberFormat(lang, { style: 'currency', currency }).format(value);
  const date = new Intl.DateTimeFormat(lang, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Beirut',
  }).format(new Date(order.created_at));
  const border =
    'border-bottom:1px solid #e9e6e7;padding:12px 8px;vertical-align:top;text-align:start;overflow-wrap:anywhere;';
  const row = (label: string, value: string) =>
    `<tr><th scope="row" style="${border}font-weight:${label === t.total ? '700' : '400'};width:44%;color:#636369">${escape(label)}</th><td style="${border}font-weight:${label === t.total ? '700' : '400'}">${escape(value)}</td></tr>`;
  const details = [
    [t.name, order.contact['name']],
    [t.email, order.contact['email']],
    [t.phone, order.contact['phone']],
    [
      t.address,
      ['address', 'apartment', 'city', 'region', 'postal', 'country']
        .map((key) => order.contact[key])
        .filter(Boolean)
        .join(', '),
    ],
    [t.notes, order.contact['notes']],
    [t.payment, t.unpaid],
  ].filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0,
  );
  const itemDetails = order.items.map((item) => {
    const name =
      item.product_name[lang] || item.product_name['en'] || item.product_name['ar'] || '';
    const variant = [item.color_name, item.size_name].filter(Boolean).join(' / ');
    const measurements = Object.entries(item.measurements ?? {})
      .map(([key, value]) => {
        const label = Object.entries(t).find(([name]) => name === key)?.[1] ?? key;
        return `${label}: ${value}`;
      })
      .join(' · ');
    const extra = [
      variant ? `${t.variant}: ${variant}` : '',
      measurements ? `${t.measurements}: ${measurements}` : '',
      item.customer_notes ? `${t.itemNotes}: ${item.customer_notes}` : '',
    ].filter(Boolean);
    return { name, extra, item };
  });
  const itemRows = itemDetails
    .map(
      ({ name, extra, item }) =>
        `<tr><td style="${border}"><strong>${escape(name)}</strong>${extra.map((line) => `<br><span style="font-size:12px;color:#636369">${escape(line)}</span>`).join('')}</td><td style="${border}">${item.quantity}</td><td style="${border}">${escape(money(item.unit_price, item.currency))}</td><td style="${border}">${escape(money(item.unit_price * item.quantity, item.currency))}</td></tr>`,
    )
    .join('');
  const totals = [
    [t.subtotal, money(order.quote.subtotal)],
    [t.shipping, money(order.quote.shipping)],
    ...(order.quote.discount > 0 ? [[t.discount, `−${money(order.quote.discount)}`]] : []),
    [t.total, money(order.quote.total)],
  ];
  const adminUrl = new URL(`/admin/orders/${encodeURIComponent(order.id)}`, siteUrl).href;
  const subject = `${manager ? t.managerTitle : t.customerTitle} · Tawakkul #${order.reference}`;
  const text = [
    'TAWAKKUL MODEST — MODESTY, EVERYWHERE.',
    title,
    intro,
    `${t.order} #${order.reference} · ${date}`,
    ...itemDetails.map(
      ({ name, extra, item }) =>
        `${name}\n${extra.join('\n')}\n${t.qty}: ${item.quantity} · ${t.unit}: ${money(item.unit_price, item.currency)} · ${t.amount}: ${money(item.unit_price * item.quantity, item.currency)}`,
    ),
    ...totals.map(([key, value]) => `${key}: ${value}`),
    ...details.map(([key, value]) => `${key}: ${value}`),
    manager ? `${t.action}: ${adminUrl}` : '',
    t.footer,
  ]
    .filter(Boolean)
    .join('\n\n');
  const html = `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;background:#faf8f9;color:#0e0e0f;font-family:Arial,sans-serif;font-size:14px;line-height:1.6"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 8px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e9e6e7">
<tr><td style="padding:32px 24px;background:#801e3e;color:#ffffff;text-align:center"><p style="margin:0;font-size:30px;font-family:Georgia,serif;letter-spacing:4px">TAWAKKUL</p><p style="margin:8px 0 0;font-size:11px;letter-spacing:3px">MODESTY, EVERYWHERE.</p></td></tr>
<tr><td style="padding:28px 20px"><h1 style="font-family:Georgia,serif;font-size:28px;line-height:1.3;color:#801e3e">${escape(title)}</h1>${manager ? '' : `<p>${escape(order.contact['name'] ?? '')}</p>`}<p>${escape(intro)}</p><p style="padding:16px;background:#faf8f9;border:1px solid #e9e6e7"><strong>${escape(t.order)} #${order.reference}</strong><br>${escape(date)}</p>
<h2 style="font-size:18px">${escape(t.items)}</h2><table width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed;font-size:12px"><thead><tr>${[t.product, t.qty, t.unit, t.amount].map((heading, index) => `<th scope="col" style="${border}color:#801e3e;width:${[40, 12, 24, 24][index]}%">${escape(heading)}</th>`).join('')}</tr></thead><tbody>${itemRows}</tbody></table>
<table width="100%" cellspacing="0" cellpadding="0" style="margin-top:20px;background:#faf8f9">${totals.map(([label, value]) => row(label, value)).join('')}</table>
<h2 style="font-size:18px;margin-top:28px">${escape(t.details)}</h2><table width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed">${details.map(([label, value]) => row(label, value)).join('')}</table>
${manager ? `<p style="margin-top:24px"><a href="${escape(adminUrl)}" style="display:inline-block;background:#801e3e;color:#ffffff;padding:12px 20px;text-decoration:none">${escape(t.action)}</a></p>` : ''}
<p style="margin-top:28px;font-size:12px;color:#636369">${escape(t.footer)}</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, html, text };
}

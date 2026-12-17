// @deno-types="npm:@types/nodemailer@8.0.2"
import nodemailer from 'npm:nodemailer@10.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.109.0';
import { EmailOrder, renderOrderEmail } from './email-template.ts';

const mailbox = 'info@tawakkulmodest.com';
const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) {
    console.error('Order email setting missing', { setting: name });
    throw new Error(`Missing server setting: ${name}`);
  }
  return value;
};
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid email snapshot.');
  return Object.fromEntries(Object.entries(value));
};
const string = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Invalid email snapshot text.');
  return value;
};
const number = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error('Invalid email snapshot amount.');
  return value;
};
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('Invalid email snapshot list.');
  return value;
};
const strings = (value: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(object(value)).map(([key, value]) => [key, string(value)]));
function parseOrder(value: unknown): EmailOrder {
  const row = object(value);
  const quote = object(row['quote']);
  const contact = object(row['contact']);
  return {
    id: string(row['id']),
    reference: number(row['reference']),
    created_at: string(row['created_at']),
    contact: Object.fromEntries(
      [
        'name',
        'email',
        'phone',
        'address',
        'apartment',
        'city',
        'region',
        'postal',
        'country',
        'notes',
        'locale',
      ]
        .filter((key) => typeof contact[key] === 'string')
        .map((key) => [key, string(contact[key])]),
    ),
    method: string(row['method']),
    quote: {
      subtotal: number(quote['subtotal']),
      shipping: number(quote['shipping']),
      discount: number(quote['discount']),
      total: number(quote['total']),
      currency: string(quote['currency']),
      code: string(quote['code']),
    },
    items: list(row['items']).map((value) => {
      const item = object(value);
      return {
        product_name: strings(item['product_name']),
        color_name: string(item['color_name']),
        size_name: string(item['size_name']),
        quantity: number(item['quantity']),
        unit_price: number(item['unit_price']),
        currency: string(item['currency']),
        measurements:
          item['measurements'] === null
            ? null
            : Object.fromEntries(
                Object.entries(object(item['measurements'])).map(([key, value]) => [
                  key,
                  number(value),
                ]),
              ),
        customer_notes: string(item['customer_notes']),
      };
    }),
  };
}

async function matchesSecret(actual: string, expected: string): Promise<boolean> {
  const hash = async (value: string) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([hash(actual), hash(expected)]);
  return a.reduce((difference, byte, index) => difference | (byte ^ b[index]), 0) === 0;
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('ORDER_EMAIL_WORKER_SECRET');
  if (!secret || !(await matchesSecret(request.headers.get('x-order-email-secret') ?? '', secret)))
    return new Response('Unauthorized', { status: 401 });
  let stage = 'site-url';
  try {
    const siteUrl = new URL(env('SITE_URL'));
    if (siteUrl.protocol !== 'https:') {
      console.error('Order email SITE_URL must use HTTPS');
      throw new Error('SITE_URL must use HTTPS.');
    }
    stage = 'supabase-client';
    const client = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    stage = 'smtp-configuration';
    const transport = nodemailer.createTransport({
      host: 'smtp.hostinger.com',
      port: 465,
      secure: true,
      auth: { user: mailbox, pass: env('SMTP_PASSWORD') },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    stage = 'claim-order-emails';
    const { data, error } = await client.rpc('claim_order_emails');
    if (error) throw new Error('Email queue unavailable.');
    stage = 'process-claimed-emails';
    const results = await Promise.allSettled(
      list(data).map(async (value) => {
        const job = object(value);
        const id = string(job['id']);
        const token = string(job['token']);
        let success = false;
        try {
          const audience = job['audience'];
          if (audience !== 'customer' && audience !== 'manager')
            throw new Error('Invalid email audience.');
          const order = parseOrder(job['payload']);
          const email = order.contact['email'];
          if (!email || !/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email))
            throw new Error('Invalid customer address.');
          const mail = renderOrderEmail(order, audience, siteUrl.origin);
          const sent = await transport.sendMail({
            from: { name: 'Tawakkul Modest', address: mailbox },
            to: audience === 'customer' ? { name: order.contact['name'], address: email } : mailbox,
            replyTo:
              audience === 'manager' ? { name: order.contact['name'], address: email } : mailbox,
            messageId: `<order-${id}@tawakkulmodest.com>`,
            ...mail,
          });
          success = sent.accepted.length > 0;
        } catch {
          // Never log customer details, SMTP responses or credentials.
          console.error('Order email delivery failed', { jobId: id });
        }
        const { error: finishError } = await client.rpc('finish_order_email', {
          p_id: id,
          p_token: token,
          p_success: success,
        });
        if (finishError) throw new Error('Unable to save email delivery receipt.');
        return success;
      }),
    );
    if (results.some((result) => result.status === 'rejected'))
      throw new Error('Email receipt unavailable.');
    return Response.json({
      processed: results.length,
      sent: results.filter((result) => result.status === 'fulfilled' && result.value).length,
    });
  } catch {
    // Log only fixed stage labels; errors can contain credentials or customer data.
    console.error('Order email worker failed; inspect queue and server settings.', { stage });
    return new Response('Email worker unavailable', { status: 503 });
  }
});

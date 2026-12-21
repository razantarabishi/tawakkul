// @deno-types="npm:@types/nodemailer@8.0.2"
import nodemailer from 'npm:nodemailer@10.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.109.0';
import { renderNewsletterEmail } from './email-template.ts';

const mailbox = 'info@tawakkulmodest.com';
/** Jobs per invocation. With the one-minute cron this caps sending at ~1,200 emails/hour. */
const batchSize = 20;
const emailPattern = /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) {
    console.error('Newsletter email setting missing', { setting: name });
    throw new Error(`Missing server setting: ${name}`);
  }
  return value;
};
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid newsletter job.');
  return Object.fromEntries(Object.entries(value));
};
const string = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Invalid newsletter job text.');
  return value;
};
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('Invalid newsletter job list.');
  return value;
};

/** Site paths resolve against SITE_URL; absolute links must be HTTPS. */
function linkUrl(value: unknown, siteUrl: URL): string | null {
  if (value === null || value === '') return null;
  const url = new URL(string(value), siteUrl);
  if (url.protocol !== 'https:') throw new Error('Invalid newsletter link.');
  return url.href;
}

/** Images must come from this project's public product-media bucket. */
function imageUrl(value: unknown, storagePrefix: string): string | null {
  if (value === null || value === '') return null;
  const url = new URL(string(value));
  return url.href.startsWith(storagePrefix) && !url.search ? url.href : null;
}

async function matchesSecret(actual: string, expected: string): Promise<boolean> {
  const hash = async (value: string) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([hash(actual), hash(expected)]);
  return a.reduce((difference, byte, index) => difference | (byte ^ b[index]), 0) === 0;
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('NEWSLETTER_WORKER_SECRET');
  if (!secret || !(await matchesSecret(request.headers.get('x-newsletter-secret') ?? '', secret)))
    return new Response('Unauthorized', { status: 401 });
  let stage = 'site-url';
  try {
    const siteUrl = new URL(env('SITE_URL'));
    if (siteUrl.protocol !== 'https:') throw new Error('SITE_URL must use HTTPS.');
    stage = 'supabase-client';
    const supabaseUrl = env('SUPABASE_URL');
    const storagePrefix = new URL('/storage/v1/object/public/product-media/', supabaseUrl).href;
    const client = createClient(supabaseUrl, env('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    stage = 'smtp-configuration';
    // One pooled connection: messages go out one after another, gentle on provider limits.
    const transport = nodemailer.createTransport({
      pool: true,
      maxConnections: 1,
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
    try {
      stage = 'claim-newsletter-emails';
      const { data, error } = await client.rpc('claim_newsletter_emails', { p_limit: batchSize });
      if (error) throw new Error('Newsletter queue unavailable.');
      stage = 'send-newsletter-emails';
      let sentCount = 0;
      const jobs = list(data);
      for (const value of jobs) {
        const job = object(value);
        const id = string(job['id']);
        const token = string(job['token']);
        let success = false;
        try {
          const email = string(job['email']);
          const unsubscribeToken = string(job['unsubscribe_token']);
          if (!emailPattern.test(email) || !uuidPattern.test(unsubscribeToken))
            throw new Error('Invalid recipient.');
          const unsubscribeUrl = new URL('/newsletter/unsubscribe', siteUrl);
          unsubscribeUrl.searchParams.set('token', unsubscribeToken);
          const mail = renderNewsletterEmail({
            locale: job['locale'] === 'ar' ? 'ar' : 'en',
            subject: string(job['subject']),
            body: string(job['body']),
            ctaLabel: string(job['cta_label']),
            ctaUrl: linkUrl(job['cta_url'], siteUrl),
            imageUrl: imageUrl(job['image_url'], storagePrefix),
            unsubscribeUrl: unsubscribeUrl.href,
            siteUrl: siteUrl.origin,
          });
          const sent = await transport.sendMail({
            from: { name: 'Tawakkul Modest', address: mailbox },
            to: email,
            replyTo: mailbox,
            messageId: `<newsletter-${id}@tawakkulmodest.com>`,
            list: { unsubscribe: [unsubscribeUrl.href, `mailto:${mailbox}?subject=unsubscribe`] },
            ...mail,
          });
          success = sent.accepted.length > 0;
        } catch {
          // Never log subscriber addresses, SMTP responses or credentials.
          console.error('Newsletter email delivery failed', { jobId: id });
        }
        const { error: finishError } = await client.rpc('finish_newsletter_email', {
          p_id: id,
          p_token: token,
          p_success: success,
        });
        if (finishError) throw new Error('Unable to save newsletter delivery receipt.');
        if (success) sentCount++;
      }
      return Response.json({ processed: jobs.length, sent: sentCount });
    } finally {
      transport.close();
    }
  } catch {
    // Log only fixed stage labels; errors can contain credentials or subscriber data.
    console.error('Newsletter worker failed; inspect queue and server settings.', { stage });
    return new Response('Newsletter worker unavailable', { status: 503 });
  }
});

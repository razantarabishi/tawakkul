import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { listValue, numericValue, objectValue, textValue } from '../../shared/utils/data-value';

export type SubscriberStatus = 'all' | 'active' | 'unsubscribed';
export type CampaignAudience = 'all' | 'en' | 'ar';
type Locale = 'en' | 'ar';

export interface NewsletterSubscriber {
  readonly id: string;
  readonly email: string;
  readonly locale: Locale;
  readonly source: string;
  readonly subscribedAt: string;
  readonly unsubscribedAt: string | null;
}
export interface ActiveSubscriberCounts {
  readonly all: number;
  readonly en: number;
  readonly ar: number;
}
export interface NewsletterCampaign {
  readonly id: string;
  readonly createdAt: string;
  readonly audience: CampaignAudience;
  readonly subject: Readonly<Partial<Record<Locale, string>>>;
  readonly recipients: number;
  readonly sent: number;
  readonly failed: number;
  readonly cancelled: number;
}
export interface CampaignInput {
  readonly id: string;
  readonly audience: CampaignAudience;
  readonly subject: Readonly<Record<Locale, string>>;
  readonly body: Readonly<Record<Locale, string>>;
  readonly ctaLabel: Readonly<Record<Locale, string>>;
  readonly ctaUrl: string;
  readonly imageUrl: string;
}
export type RecipientStatus = 'sent' | 'sending' | 'waiting' | 'retrying' | 'failed' | 'cancelled';
export interface CampaignRecipient {
  readonly id: string;
  readonly email: string;
  readonly locale: Locale;
  readonly status: RecipientStatus;
  readonly attempts: number;
  readonly sentAt: string | null;
  readonly nextAttemptAt: string;
  readonly lastError: string;
}
export interface WorkerCall {
  readonly at: string;
  /** False while pg_net has not received an answer yet. */
  readonly answered: boolean;
  readonly statusCode: number | null;
  readonly timedOut: boolean;
  readonly error: string;
  readonly body: string;
}
export interface CampaignDetails {
  readonly id: string;
  readonly createdAt: string;
  readonly audience: CampaignAudience;
  readonly sentBy: string;
  readonly content: readonly {
    readonly locale: Locale;
    readonly subject: string;
    readonly body: string;
    readonly ctaLabel: string;
  }[];
  readonly ctaUrl: string;
  readonly imageUrl: string;
  readonly setup: {
    readonly activated: boolean;
    readonly scheduled: boolean;
    readonly lastCall: WorkerCall | null;
  };
  readonly total: number;
  readonly recipients: CampaignRecipient[];
}

/** Translation key suffix under ADMIN.NEWSLETTER for a failed request. */
export class NewsletterError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}

function locale(value: unknown): Locale {
  if (value !== 'en' && value !== 'ar') throw new Error('Invalid newsletter locale.');
  return value;
}
function optionalText(value: unknown): string {
  return value === null || value === undefined ? '' : textValue(value);
}
function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid newsletter flag.');
  return value;
}
function recipientStatus(row: Record<string, unknown>, attempts: number): RecipientStatus {
  if (row['sent_at'] !== null) return 'sent';
  if (row['cancelled_at'] !== null) return 'cancelled';
  if (flag(row['sending'])) return 'sending';
  if (attempts >= 6) return 'failed';
  return attempts > 0 ? 'retrying' : 'waiting';
}
function audience(value: unknown): CampaignAudience {
  if (value !== 'all' && value !== 'en' && value !== 'ar')
    throw new Error('Invalid newsletter audience.');
  return value;
}

@Injectable()
export class NewsletterAdminService {
  private readonly client = inject(SupabaseService).client;

  async subscribers(
    search: string,
    status: SubscriberStatus,
    page: number,
    size: number,
    signal: AbortSignal,
  ) {
    const result = objectValue(
      await this.request(
        'get_admin_newsletter_subscribers',
        { p_search: search, p_status: status, p_page: page, p_size: size },
        signal,
      ),
    );
    const active = objectValue(result['active']);
    return {
      total: numericValue(result['total']),
      active: {
        all: numericValue(active['all']),
        en: numericValue(active['en']),
        ar: numericValue(active['ar']),
      } satisfies ActiveSubscriberCounts,
      items: listValue(result['items']).map((value): NewsletterSubscriber => {
        const row = objectValue(value);
        return {
          id: textValue(row['id']),
          email: textValue(row['email']),
          locale: locale(row['locale']),
          source: textValue(row['source']),
          subscribedAt: textValue(row['created_at']),
          unsubscribedAt:
            row['unsubscribed_at'] === null ? null : textValue(row['unsubscribed_at']),
        };
      }),
    };
  }

  async campaigns(page: number, size: number, signal: AbortSignal) {
    const result = objectValue(
      await this.request('get_admin_newsletter_campaigns', { p_page: page, p_size: size }, signal),
    );
    return {
      total: numericValue(result['total']),
      items: listValue(result['items']).map((value): NewsletterCampaign => {
        const row = objectValue(value);
        const subject = objectValue(row['subject']);
        return {
          id: textValue(row['id']),
          createdAt: textValue(row['created_at']),
          audience: audience(row['audience']),
          subject: {
            ...(typeof subject['en'] === 'string' ? { en: subject['en'] } : {}),
            ...(typeof subject['ar'] === 'string' ? { ar: subject['ar'] } : {}),
          },
          recipients: numericValue(row['recipients']),
          sent: numericValue(row['sent']),
          failed: numericValue(row['failed']),
          cancelled: numericValue(row['cancelled']),
        };
      }),
    };
  }

  async campaign(id: string, page: number, size: number, signal: AbortSignal) {
    const result = objectValue(
      await this.request(
        'get_admin_newsletter_campaign',
        { p_id: id, p_page: page, p_size: size },
        signal,
      ),
    );
    const campaign = objectValue(result['campaign']);
    const setup = objectValue(result['setup']);
    const subject = objectValue(campaign['subject']);
    const body = objectValue(campaign['body']);
    const ctaLabel = objectValue(campaign['cta_label']);
    const call = setup['last_call'] === null ? null : objectValue(setup['last_call']);
    return {
      id: textValue(campaign['id']),
      createdAt: textValue(campaign['created_at']),
      audience: audience(campaign['audience']),
      sentBy: optionalText(campaign['sent_by']),
      content: (['en', 'ar'] as const)
        .filter((l) => typeof subject[l] === 'string' && subject[l] !== '')
        .map((l) => ({
          locale: l,
          subject: textValue(subject[l]),
          body: optionalText(body[l]),
          ctaLabel: optionalText(ctaLabel[l]),
        })),
      ctaUrl: optionalText(campaign['cta_url']),
      imageUrl: optionalText(campaign['image_url']),
      setup: {
        activated: flag(setup['activated']),
        scheduled: flag(setup['scheduled']),
        lastCall: call && {
          at: textValue(call['at']),
          answered: flag(call['answered']),
          statusCode: call['status_code'] === null ? null : numericValue(call['status_code']),
          timedOut: flag(call['timed_out']),
          error: optionalText(call['error']),
          body: optionalText(call['body']),
        },
      },
      total: numericValue(result['total']),
      recipients: listValue(result['recipients']).map((value): CampaignRecipient => {
        const row = objectValue(value);
        const attempts = numericValue(row['attempts']);
        return {
          id: textValue(row['id']),
          email: textValue(row['email']),
          locale: locale(row['locale']),
          status: recipientStatus(row, attempts),
          attempts,
          sentAt: row['sent_at'] === null ? null : textValue(row['sent_at']),
          nextAttemptAt: textValue(row['next_attempt_at']),
          lastError: optionalText(row['last_error']),
        };
      }),
    } satisfies CampaignDetails;
  }

  /** Queues the campaign; returns the number of recipients. Safe to retry with the same id. */
  async send(input: CampaignInput): Promise<number> {
    const result = objectValue(
      await this.request('send_admin_newsletter_campaign', {
        p_id: input.id,
        p_audience: input.audience,
        p_subject: input.subject,
        p_body: input.body,
        p_cta_label: input.ctaLabel,
        p_cta_url: input.ctaUrl,
        p_image_url: input.imageUrl,
      }),
    );
    return numericValue(result['recipients']);
  }

  /** Retries a campaign's undelivered recipients; returns how many were queued again. */
  async resend(id: string): Promise<number> {
    return numericValue(await this.request('resend_admin_newsletter_campaign', { p_id: id }));
  }

  async unsubscribe(id: string): Promise<void> {
    await this.request('unsubscribe_admin_newsletter_subscriber', { p_id: id });
  }

  private async request(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = this.client.rpc(name, args);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) {
      if (error.code === '42501') throw new NewsletterError('ACCESS_ERROR');
      if (error.code === 'P0002') throw new NewsletterError('NO_RECIPIENTS');
      if (['PGRST202', '42883', '42P01'].includes(error.code))
        throw new NewsletterError('SETUP_REQUIRED');
      if (['22023', '22P02'].includes(error.code)) throw new NewsletterError('INVALID');
      throw new NewsletterError('REQUEST_ERROR');
    }
    return data;
  }
}

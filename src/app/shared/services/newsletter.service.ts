import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { AppLanguage } from './language.service';

export type NewsletterSource = 'home' | 'footer';
export type NewsletterResult = 'subscribed' | 'already_subscribed';

@Injectable({ providedIn: 'root' })
export class NewsletterService {
  private readonly client = inject(SupabaseService).client;

  /** Subscribes an address and reports whether it was already on the list. */
  async subscribe(
    email: string,
    locale: AppLanguage,
    source: NewsletterSource,
  ): Promise<NewsletterResult> {
    const { data, error } = await this.client.rpc('subscribe_newsletter', {
      p_email: email,
      p_locale: locale,
      p_source: source,
    });
    if (error) throw new Error('Unable to subscribe to the newsletter');
    // Before the 20261220120000 migration the RPC returned nothing for both cases.
    return data === 'already_subscribed' ? 'already_subscribed' : 'subscribed';
  }
}

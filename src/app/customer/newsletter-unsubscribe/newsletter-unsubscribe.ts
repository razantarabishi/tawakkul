import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { map } from 'rxjs';
import { NewsletterService } from '../../shared/services/newsletter.service';

const TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Target of the unsubscribe link in newsletter emails. Unsubscribing needs a click, so mail
 * security scanners that open links automatically cannot unsubscribe anyone.
 */
@Component({
  selector: 'app-newsletter-unsubscribe',
  imports: [RouterLink, TranslatePipe],
  templateUrl: './newsletter-unsubscribe.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewsletterUnsubscribe {
  private readonly newsletter = inject(NewsletterService);
  private readonly token = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.get('token') ?? '')),
    { initialValue: '' },
  );
  protected readonly validToken = computed(() => TOKEN_PATTERN.test(this.token()));
  protected readonly state = signal<'idle' | 'busy' | 'done' | 'invalid' | 'error'>('idle');

  protected async confirm(): Promise<void> {
    if (this.state() === 'busy' || this.state() === 'done') return;
    if (!this.validToken()) {
      this.state.set('invalid');
      return;
    }
    this.state.set('busy');
    try {
      const result = await this.newsletter.unsubscribe(this.token());
      this.state.set(result === 'not_found' ? 'invalid' : 'done');
    } catch {
      this.state.set('error');
    }
  }
}

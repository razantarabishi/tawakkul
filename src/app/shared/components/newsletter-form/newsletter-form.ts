import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../../core/services/auth';
import { LanguageService } from '../../services/language.service';
import { NewsletterService, NewsletterSource } from '../../services/newsletter.service';
import { NotificationService } from '../../services/notification.service';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-newsletter-form',
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe],
  templateUrl: './newsletter-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewsletterForm {
  readonly source = input.required<NewsletterSource>();
  readonly dark = input(false);

  private readonly newsletter = inject(NewsletterService);
  private readonly notifications = inject(NotificationService);
  private readonly language = inject(LanguageService);
  private readonly auth = inject(AuthService);

  protected readonly email = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(254), Validators.pattern(EMAIL_PATTERN)],
  });
  protected readonly form = new FormGroup({ email: this.email });
  protected readonly state = signal<'idle' | 'sending' | 'done' | 'exists' | 'login'>('idle');
  protected readonly showError = signal(false);

  protected async submit(): Promise<void> {
    if (this.state() === 'sending') return;
    try {
      await this.auth.initialize();
    } catch {
      // A failed session restore is treated as signed out below.
    }
    if (!this.auth.user()) {
      this.showError.set(false);
      this.state.set('login');
      this.notifications.info('FOOTER.LOGIN_TO_SUBSCRIBE');
      return;
    }
    this.email.setValue(this.email.value.trim());
    if (this.email.invalid) {
      this.showError.set(true);
      return;
    }
    this.showError.set(false);
    this.state.set('sending');
    this.email.disable();
    try {
      const result = await this.newsletter.subscribe(
        this.email.value,
        this.language.language(),
        this.source(),
      );
      this.email.reset();
      if (result === 'already_subscribed') {
        this.state.set('exists');
        this.notifications.info('FOOTER.ALREADY_SUBSCRIBED');
      } else {
        this.state.set('done');
        this.notifications.success('FOOTER.SUBSCRIBE_SUCCESS');
      }
    } catch {
      this.state.set('idle');
      this.notifications.error('FOOTER.SUBSCRIBE_ERROR');
    } finally {
      this.email.enable();
    }
  }

  protected edited(): void {
    if (this.state() === 'done' || this.state() === 'exists' || this.state() === 'login')
      this.state.set('idle');
    if (this.showError() && this.email.valid) this.showError.set(false);
  }
}

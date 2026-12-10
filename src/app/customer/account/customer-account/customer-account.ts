import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { AccountState } from '../account-state';
import { ProfileService } from '../profile.service';
import { NotificationService } from '../../../shared/services/notification.service';

@Component({
  selector: 'app-customer-account',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, TranslatePipe, NgTemplateOutlet],
  templateUrl: './customer-account.html',
  providers: [AccountState],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerAccount {
  protected readonly account = inject(AccountState);
  protected readonly profile = this.account.profile;
  protected readonly signingOut = this.account.signingOut;
  protected readonly avatarFailed = signal(false);
  private readonly notifications = inject(NotificationService);
  private readonly service = inject(ProfileService);
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);
  protected readonly avatarDisplayUrl = computed(() =>
    this.profile.hasValue()
      ? this.profile.value()?.avatarDisplayUrl
      : this.service.cachedAvatarDisplayUrl(this.account.user()?.id ?? ''),
  );
  protected readonly fullName = computed(() => {
    const profile = this.profile.hasValue() ? this.profile.value() : undefined;
    return [profile?.firstName, profile?.lastName].filter(Boolean).join(' ');
  });
  protected readonly initials = computed(() => {
    const profile = this.profile.hasValue() ? this.profile.value() : undefined;
    const initials = [profile?.firstName, profile?.lastName]
      .map((name) => name?.trim()[0] ?? '')
      .join('');
    return (initials || this.account.user()?.email?.[0] || '').toLocaleUpperCase(
      this.language.language(),
    );
  });
  protected readonly memberSince = computed(() => {
    const created = new Date(this.account.user()?.created_at ?? '');
    return Number.isNaN(created.getTime())
      ? ''
      : new Intl.DateTimeFormat(this.language.language(), {
          month: 'long',
          year: 'numeric',
        }).format(created);
  });

  constructor() {
    effect(() => {
      if (this.account.auth.ready() && !this.account.user() && !this.signingOut()) {
        void this.router.navigate(['/login'], {
          queryParams: { returnUrl: this.router.url },
          replaceUrl: true,
        });
      }
    });
  }

  protected async signOut(): Promise<void> {
    if (this.signingOut() || this.account.busy()) return;
    this.signingOut.set(true);
    try {
      await this.account.auth.signOut();
      this.notifications.success('AUTH.SIGNED_OUT');
      await this.router.navigate(['/login'], { replaceUrl: true });
    } catch {
      this.notifications.error('AUTH.ERRORS.SIGN_OUT');
    } finally {
      this.signingOut.set(false);
    }
  }
}

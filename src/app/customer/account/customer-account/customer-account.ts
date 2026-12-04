import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { AccountState } from '../account-state';
import { AvatarUploadError, ProfileService } from '../profile.service';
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
  protected readonly saving = this.account.saving;
  protected readonly editing = this.account.editing;
  protected readonly avatarUploading = this.account.avatarUploading;
  protected readonly signingOut = this.account.signingOut;
  protected readonly avatarFailed = signal(false);
  private readonly notifications = inject(NotificationService);
  private readonly service = inject(ProfileService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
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

  protected async uploadAvatar(event: Event): Promise<void> {
    if (!(event.target instanceof HTMLInputElement)) return;
    const file = event.target.files?.item(0);
    event.target.value = '';
    if (
      !file ||
      this.avatarUploading() ||
      this.saving() ||
      this.editing() ||
      this.signingOut() ||
      !this.profile.hasValue()
    )
      return;
    const current = this.profile.value();
    if (!current) return;
    const userId = this.account.user()?.id;
    if (!userId) return;
    this.avatarUploading.set(true);
    try {
      const profile = await this.service.uploadAvatar(userId, file, current.avatarUrl);
      if (this.destroyRef.destroyed || this.account.user()?.id !== userId) return;
      this.profile.set(profile);
      this.avatarFailed.set(false);
      this.notifications.success('ACCOUNT.AVATAR_SAVED', {
        titleKey: 'ACCOUNT.AVATAR_SAVED_TITLE',
      });
    } catch (error: unknown) {
      if (this.destroyRef.destroyed || this.account.user()?.id !== userId) return;
      const reason = error instanceof AvatarUploadError ? error.reason : 'upload';
      this.notifications.error(
        reason === 'type'
          ? 'ACCOUNT.AVATAR_TYPE_ERROR'
          : reason === 'size'
            ? 'ACCOUNT.AVATAR_SIZE_ERROR'
            : reason === 'invalid'
              ? 'ACCOUNT.AVATAR_INVALID_ERROR'
              : 'ACCOUNT.AVATAR_UPLOAD_ERROR',
        { titleKey: 'ACCOUNT.AVATAR_ERROR_TITLE' },
      );
    } finally {
      this.avatarUploading.set(false);
    }
  }
}

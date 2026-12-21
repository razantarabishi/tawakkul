import { CountriesService } from '../../shared/services/countries.service';
import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
  resource,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { isAuthApiError } from '@supabase/supabase-js';
import { AuthService, RoleAccessError } from '../../core/services/auth';
import { NotificationService } from '../../shared/services/notification.service';
import { LanguageService } from '../../shared/services/language.service';
import {
  AuthScreen,
  AuthScreenMode,
  AuthSubmission,
  PasswordRecoveryStatus,
} from '../../shared/components/auth-screen/auth-screen';

@Component({
  selector: 'app-auth-page',
  providers: [CountriesService],
  imports: [AuthScreen, TranslatePipe],
  templateUrl: './auth-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly notifications = inject(NotificationService);
  private readonly language = inject(LanguageService);
  protected readonly auth = inject(AuthService);
  protected readonly busy = signal(false);
  protected readonly signingIn = signal(false);
  protected readonly errorKey = signal('');
  protected readonly successKey = signal('');
  /** State of the recovery session opened by the emailed reset link. */
  protected readonly recoveryStatus = signal<PasswordRecoveryStatus>('checking');
  protected readonly resetLinkSent = signal(false);
  private recoveryHandled = false;
  private passwordUpdated = false;
  private confirmationHandled = false;
  private readonly segments = toSignal(this.route.url, { initialValue: this.route.snapshot.url });
  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly mode = computed<AuthScreenMode>(() => {
    switch (this.segments()[0]?.path) {
      case 'register':
        return 'register';
      case 'forgot-password':
        return 'forgot-password';
      case 'reset-password':
        return 'reset-password';
      default:
        return 'login';
    }
  });

  protected readonly imageSrc = '/assets/images/signin-img.webp';

  private readonly countriesService = inject(CountriesService);
  protected readonly countries = resource({
    params: () => (this.mode() === 'register' ? true : undefined),
    loader: ({ abortSignal }) => this.countriesService.phoneCountries(abortSignal),
  });

  constructor() {
    effect(() => {
      const errorKey = this.errorKey();
      const successKey = this.successKey();
      untracked(() => {
        if (errorKey) this.notifications.error(errorKey);
        if (successKey) {
          if (successKey === 'AUTH.RESET.SENT') {
            this.notifications.success(successKey, { titleKey: 'AUTH.RESET.SENT_TITLE' });
          } else if (
            successKey === 'AUTH.REGISTER.CONFIRMED' ||
            successKey === 'AUTH.REGISTER.SUCCESS' ||
            successKey === 'AUTH.RESET_PASSWORD.SUCCESS'
          ) {
            this.notifications.success(successKey);
          } else {
            this.notifications.info(successKey);
          }
        }
      });
    });
    effect(() => {
      if (
        this.auth.ready() &&
        this.auth.user() &&
        !this.busy() &&
        !this.signingIn() &&
        // The reset link signs the user in; stay here so they can set the new password.
        this.mode() !== 'reset-password' &&
        this.queryParams().get('confirmed') !== '1' &&
        !this.queryParams().has('access')
      ) {
        void this.router.navigateByUrl(this.accountReturnUrl(), { replaceUrl: true });
      }
    });
    effect(() => {
      this.mode();
      const registered = this.queryParams().get('registered');
      this.errorKey.set(
        registered === 'confirmation-expired'
          ? 'AUTH.ERRORS.CONFIRMATION'
          : registered === 'confirmation-error'
            ? 'AUTH.ERRORS.CONFIRMATION_FAILED'
            : this.queryParams().get('access') === 'verification-error'
              ? 'AUTH.ERRORS.ROLE_ACCESS'
              : '',
      );
      this.successKey.set(
        this.mode() === 'login' && registered === 'confirm'
          ? 'AUTH.REGISTER.CHECK_EMAIL'
          : this.mode() === 'login' && registered === 'confirmation-missing'
            ? 'AUTH.REGISTER.CONFIRMATION_RETURN'
            : this.mode() === 'login' && registered === 'verified'
              ? 'AUTH.REGISTER.CONFIRMED'
              : this.mode() === 'login' && registered === 'created'
                ? 'AUTH.REGISTER.SUCCESS'
                : this.mode() === 'login' && this.queryParams().get('reset') === 'done'
                  ? 'AUTH.RESET_PASSWORD.SUCCESS'
                  : this.queryParams().get('access') === 'manager'
                    ? 'AUTH.MANAGER_LOGIN'
                    : '',
      );
    });
    if (this.mode() === 'reset-password') {
      void this.language.setLanguage(this.route.snapshot.queryParamMap.get('lang') ?? '');
    }
    effect(() => {
      if (this.auth.ready() && this.mode() === 'reset-password' && !this.recoveryHandled) {
        this.recoveryHandled = true;
        void this.checkRecoveryLink();
      }
    });
    inject(DestroyRef).onDestroy(() => {
      // Do not leave the one-time recovery session signed in if the page is abandoned.
      if (this.recoveryStatus() === 'ready' && !this.passwordUpdated) {
        void this.auth.signOut().catch(() => undefined);
      }
    });
    effect(() => {
      if (
        this.auth.ready() &&
        this.mode() === 'login' &&
        this.queryParams().get('confirmed') === '1' &&
        !this.confirmationHandled
      ) {
        this.confirmationHandled = true;
        void this.finishConfirmation();
      }
    });
  }

  protected async submit(details: AuthSubmission): Promise<void> {
    if (this.busy() || details.mode !== this.mode()) return;
    // Keep the sign-in form mounted while the session, role and destination resolve.
    this.signingIn.set(details.mode === 'login');
    this.busy.set(true);
    this.errorKey.set('');
    this.successKey.set('');
    try {
      if (details.mode === 'register') {
        const origin = this.document.location.origin;
        const confirmEmail = await this.auth.register(
          details,
          new URL('/login?confirmed=1', origin).href,
        );
        await this.router.navigate(['/login'], {
          queryParams: { registered: confirmEmail ? 'confirm' : 'created' },
        });
      } else if (details.mode === 'login') {
        await this.auth.signIn(details.email, details.password);
        const manager = await this.auth.hasManagerAccess();
        await this.router.navigateByUrl(manager ? '/admin/dashboard' : this.accountReturnUrl());
      } else {
        await this.continuePasswordReset(details);
      }
    } catch (error: unknown) {
      if (error instanceof RoleAccessError) {
        await this.auth.signOut().catch(() => undefined);
      }
      this.errorKey.set(this.authErrorKey(error, details.mode));
    } finally {
      this.signingIn.set(false);
      this.busy.set(false);
    }
  }

  private async continuePasswordReset(details: AuthSubmission): Promise<void> {
    if (details.mode === 'forgot-password') {
      // Carry the current language so the link opens the new-password page in it,
      // even in another browser or email app without the saved preference.
      const redirectTo = new URL('/reset-password', this.document.location.origin);
      redirectTo.searchParams.set('lang', this.language.language());
      await this.auth.requestPasswordReset(details.email, redirectTo.href);
      this.resetLinkSent.set(true);
      this.successKey.set('AUTH.RESET.SENT');
      return;
    }
    if (this.recoveryStatus() !== 'ready') return;
    await this.auth.updatePassword(details.password);
    this.passwordUpdated = true;
    await this.auth.signOut();
    await this.router.navigate(['/login'], { queryParams: { reset: 'done' }, replaceUrl: true });
  }

  private async checkRecoveryLink(): Promise<void> {
    const result = await this.auth.completePasswordRecovery().catch(() => 'failed' as const);
    this.recoveryStatus.set(result === 'ready' ? 'ready' : 'invalid');
    if (result === 'expired') this.errorKey.set('AUTH.ERRORS.RESET_LINK_EXPIRED');
  }

  private accountReturnUrl(): string {
    const returnUrl = this.queryParams().get('returnUrl');
    // Accept only known account and shopping destinations; never redirect to an arbitrary URL.
    return returnUrl &&
      /^(?:\/account(?:\/(?:details|wishlist))?|\/checkout|\/bag)$/.test(returnUrl)
      ? returnUrl
      : '/account/details';
  }

  private async finishConfirmation(): Promise<void> {
    this.busy.set(true);
    try {
      // The SDK may establish a session from the confirmation link. Return to
      // credentials login, matching the same flow as immediate signup success.
      const result = await this.auth.completeEmailConfirmation();
      await this.router.navigate(['/login'], {
        queryParams: {
          registered:
            result === 'verified'
              ? 'verified'
              : result === 'failed'
                ? 'confirmation-error'
                : `confirmation-${result}`,
        },
        replaceUrl: true,
      });
    } catch {
      this.errorKey.set('AUTH.ERRORS.SIGN_OUT');
    } finally {
      this.busy.set(false);
    }
  }

  private authErrorKey(error: unknown, mode: AuthScreenMode): string {
    if (error instanceof RoleAccessError) return 'AUTH.ERRORS.ROLE_ACCESS';
    if (isAuthApiError(error)) {
      switch (error.code) {
        case 'invalid_credentials':
          return 'AUTH.ERRORS.CREDENTIALS';
        case 'email_not_confirmed':
          return 'AUTH.ERRORS.CONFIRM_EMAIL';
        case 'user_already_exists':
        case 'email_exists':
          return 'AUTH.ERRORS.EXISTS';
        case 'weak_password':
          return 'AUTH.ERRORS.WEAK_PASSWORD';
        case 'same_password':
          return 'AUTH.ERRORS.SAME_PASSWORD';
        case 'session_not_found':
        case 'session_expired':
          return mode === 'reset-password' ? 'AUTH.ERRORS.RESET_SESSION' : 'AUTH.ERRORS.LOGIN';
        case 'over_email_send_rate_limit':
        case 'over_request_rate_limit':
          return 'AUTH.ERRORS.RATE_LIMIT';
      }
    }
    return mode === 'register'
      ? 'AUTH.ERRORS.REGISTER'
      : mode === 'forgot-password' || mode === 'reset-password'
        ? 'AUTH.ERRORS.RESET'
        : 'AUTH.ERRORS.LOGIN';
  }
}

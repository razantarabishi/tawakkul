import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

export type AuthScreenMode = 'login' | 'register' | 'forgot-password';

@Component({
  selector: 'app-auth-screen',
  imports: [RouterLink, TranslatePipe],
  templateUrl: './auth-screen.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthScreen {
  readonly mode = input<AuthScreenMode>('login');
  readonly signInRoute = input.required<string>();
  readonly forgotPasswordRoute = input.required<string>();
  // Omit this route when reusing the sign-in screen for administrators.
  readonly createAccountRoute = input<string>();
  readonly imageSrc = input<string>();
  readonly termsRoute = input<string>();
  readonly privacyRoute = input<string>();

  protected readonly passwordVisible = signal(false);
  protected readonly confirmPasswordVisible = signal(false);
  protected readonly contentKey = computed(() => {
    switch (this.mode()) {
      case 'register':
        return 'AUTH.REGISTER';
      case 'forgot-password':
        return 'AUTH.RESET';
      default:
        return 'AUTH.LOGIN';
    }
  });
}

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { AuthScreen, AuthScreenMode } from '../../shared/components/auth-screen/auth-screen';

@Component({
  selector: 'app-auth-page',
  imports: [AuthScreen],
  templateUrl: './auth-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthPage {
  private readonly route = inject(ActivatedRoute);
  private readonly segments = toSignal(this.route.url, { initialValue: this.route.snapshot.url });

  protected readonly mode = computed<AuthScreenMode>(() => {
    switch (this.segments()[0]?.path) {
      case 'register':
        return 'register';
      case 'forgot-password':
        return 'forgot-password';
      default:
        return 'login';
    }
  });
}

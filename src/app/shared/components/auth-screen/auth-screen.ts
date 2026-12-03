import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

export type AuthScreenMode = 'login' | 'register' | 'forgot-password';

export interface AuthSubmission {
  readonly mode: AuthScreenMode;
  readonly email: string;
  readonly password: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly phone: string;
}

@Component({
  selector: 'app-auth-screen',
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe],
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
  readonly busy = input(false);
  readonly errorKey = input('');
  readonly successKey = input('');
  readonly submitted = output<AuthSubmission>();
  private readonly builder = inject(FormBuilder).nonNullable;
  protected readonly form = this.builder.group({
    firstName: [''],
    lastName: [''],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    phone: ['', Validators.maxLength(40)],
    password: [''],
    confirmPassword: [''],
    terms: [false],
  });

  constructor() {
    effect(() => {
      const register = this.mode() === 'register';
      const controls = this.form.controls;
      this.form.reset();
      this.passwordVisible.set(false);
      this.confirmPasswordVisible.set(false);
      const nameValidators = [
        Validators.required,
        Validators.maxLength(120),
        Validators.pattern(/\S/),
      ];
      controls.firstName.setValidators(register ? nameValidators : []);
      controls.lastName.setValidators(register ? nameValidators : []);
      controls.password.setValidators(
        this.mode() === 'forgot-password'
          ? []
          : register
            ? [
                Validators.required,
                Validators.minLength(8),
                Validators.maxLength(128),
                Validators.pattern(/^(?=.*\p{L})(?=.*\p{N}).+$/u),
              ]
            : [Validators.required],
      );
      controls.confirmPassword.setValidators(register ? [Validators.required] : []);
      controls.terms.setValidators(register ? [Validators.requiredTrue] : []);
      for (const control of Object.values(controls))
        control.updateValueAndValidity({ emitEvent: false });
    });
  }

  protected invalid(field: keyof AuthScreen['form']['controls']): boolean {
    const control = this.form.controls[field];
    return control.touched && control.invalid;
  }

  protected readonly passwordMismatch = () =>
    this.mode() === 'register' &&
    this.form.controls.confirmPassword.touched &&
    this.form.controls.password.value !== this.form.controls.confirmPassword.value;

  protected submit(): void {
    if (this.busy() || this.mode() === 'forgot-password') return;
    this.form.markAllAsTouched();
    if (this.form.invalid || this.passwordMismatch()) return;
    const values = this.form.getRawValue();
    this.passwordVisible.set(false);
    this.confirmPasswordVisible.set(false);
    this.submitted.emit({
      mode: this.mode(),
      email: values.email.trim(),
      password: values.password,
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      phone: values.phone.trim(),
    });
    // Keep sign-in credentials masked in the form until navigation or retry.
    if (this.mode() !== 'login') {
      this.form.controls.password.reset();
      this.form.controls.confirmPassword.reset();
    }
  }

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

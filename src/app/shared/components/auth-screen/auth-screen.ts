import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Select } from 'primeng/select';
import { PhoneCountry } from '../../models/country';
import { FormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FormFields } from '../form-fields/form-fields';
import { FormField } from '../form-fields/form-field';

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
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe, Select, FormFields],
  templateUrl: './auth-screen.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthScreen {
  readonly mode = input<AuthScreenMode>('login');
  readonly countries = input<PhoneCountry[]>([]);
  readonly countriesLoading = input(false);
  readonly countriesError = input(false);
  readonly retryCountries = output<void>();
  private readonly phoneValidator: ValidatorFn = (control) => {
    const value: unknown = control.value;
    if (typeof value !== 'string' || !value.trim()) return { required: true };
    if (!/^[0-9][0-9 ()-]*$/.test(value.trim())) return { phone: true };
    const digits = value.replace(/\D/g, '');
    const country = untracked(() =>
      this.countries().find((country) => country.isoCode === this.form.controls.country.value),
    );
    return !country || digits.length < 4 || country.dialCode.length - 1 + digits.length > 15
      ? { phone: true }
      : null;
  };
  readonly signInRoute = input.required<string>();
  readonly forgotPasswordRoute = input.required<string>();
  // Omit this route when reusing the sign-in screen for administrators.
  readonly createAccountRoute = input<string>();
  readonly imageSrc = input<string>();
  readonly termsRoute = input<string>();
  readonly privacyRoute = input<string>();
  readonly busy = input(false);
  readonly submitted = output<AuthSubmission>();
  private readonly builder = inject(FormBuilder).nonNullable;
  protected readonly form = this.builder.group({
    firstName: [''],
    lastName: [''],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    country: [''],
    phone: [{ value: '', disabled: true }],
    password: [''],
    confirmPassword: [''],
    terms: [false],
  });

  private readonly fields = viewChildren(FormFields);
  protected readonly nameFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'auth-first-name',
      labelKey: 'AUTH.FIRST_NAME',
      placeholderKey: 'AUTH.PLACEHOLDERS.FIRST_NAME',
      autocomplete: 'given-name',
      maxLength: 120,
      control: this.form.controls.firstName,
      errorKey: 'AUTH.VALIDATION.FIRST_NAME',
    },
    {
      kind: 'input',
      id: 'auth-last-name',
      labelKey: 'AUTH.LAST_NAME',
      placeholderKey: 'AUTH.PLACEHOLDERS.LAST_NAME',
      autocomplete: 'family-name',
      maxLength: 120,
      control: this.form.controls.lastName,
      errorKey: 'AUTH.VALIDATION.LAST_NAME',
    },
  ];
  protected readonly emailFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'auth-email',
      labelKey: 'AUTH.EMAIL',
      type: 'email',
      placeholderKey: 'AUTH.PLACEHOLDERS.EMAIL',
      autocomplete: 'email',
      direction: 'ltr',
      maxLength: 254,
      control: this.form.controls.email,
      errorKey: 'AUTH.VALIDATION.EMAIL',
    },
  ];
  protected readonly phoneFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'auth-phone',
      labelKey: 'AUTH.PHONE',
      type: 'tel',
      hideLabel: true,
      placeholderKey: 'AUTH.PHONE_PLACEHOLDER',
      autocomplete: 'tel-national',
      direction: 'ltr',
      maxLength: 25,
      control: this.form.controls.phone,
      errorKey: 'AUTH.VALIDATION.PHONE',
    },
  ];
  protected readonly passwordFields = computed<readonly FormField[]>(() => [
    {
      kind: 'input',
      id: 'auth-password',
      labelKey: 'AUTH.PASSWORD',
      type: 'password',
      placeholderKey: 'AUTH.PLACEHOLDERS.PASSWORD',
      passwordToggle: true,
      autocomplete: this.mode() === 'register' ? 'new-password' : 'current-password',
      control: this.form.controls.password,
      hintKey: this.mode() === 'register' ? 'AUTH.PASSWORD_REQUIREMENTS' : undefined,
      errorKey:
        this.mode() === 'register'
          ? 'AUTH.VALIDATION.PASSWORD'
          : 'AUTH.VALIDATION.PASSWORD_REQUIRED',
    },
  ]);
  protected readonly confirmPasswordFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'auth-confirm-password',
      labelKey: 'AUTH.CONFIRM_PASSWORD',
      type: 'password',
      placeholderKey: 'AUTH.PLACEHOLDERS.CONFIRM_PASSWORD',
      passwordToggle: true,
      autocomplete: 'new-password',
      control: this.form.controls.confirmPassword,
      errorKey: 'AUTH.VALIDATION.CONFIRM_PASSWORD',
    },
  ];

  private readonly countryValue = toSignal(this.form.controls.country.valueChanges, {
    initialValue: '',
  });
  protected readonly selectedCountry = computed(() =>
    this.countries().find((country) => country.isoCode === this.countryValue()),
  );

  constructor() {
    this.form.controls.password.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.form.controls.confirmPassword.updateValueAndValidity());
    effect(() => {
      const register = this.mode() === 'register';
      const controls = this.form.controls;
      this.form.reset();
      untracked(() => this.fields().forEach((fields) => fields.hidePasswords()));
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
      controls.country.setValidators(register ? [Validators.required] : []);
      controls.phone.setValidators(register ? [this.phoneValidator] : []);
      controls.confirmPassword.setValidators(
        register
          ? [
              Validators.required,
              (control) => (control.value === controls.password.value ? null : { mismatch: true }),
            ]
          : [],
      );
      controls.terms.setValidators(register ? [Validators.requiredTrue] : []);
      for (const control of Object.values(controls))
        control.updateValueAndValidity({ emitEvent: false });
    });
    effect(() => {
      const phone = this.form.controls.phone;
      if (
        this.mode() === 'register' &&
        this.selectedCountry() &&
        !this.countriesLoading() &&
        !this.countriesError()
      )
        phone.enable({ emitEvent: false });
      else phone.disable({ emitEvent: false });
      phone.updateValueAndValidity({ emitEvent: false });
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
    const country = this.selectedCountry();
    if (
      this.mode() === 'register' &&
      (!country ||
        this.countriesLoading() ||
        this.countriesError() ||
        this.form.controls.phone.disabled)
    )
      return;
    const values = this.form.getRawValue();
    this.fields().forEach((fields) => fields.hidePasswords());
    this.submitted.emit({
      mode: this.mode(),
      email: values.email.trim(),
      password: values.password,
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      phone:
        this.mode() === 'register' && country
          ? country.dialCode + values.phone.replace(/\D/g, '')
          : values.phone.trim(),
    });
    // Keep sign-in credentials masked in the form until navigation or retry.
    if (this.mode() !== 'login') {
      this.form.controls.password.reset();
      this.form.controls.confirmPassword.reset();
    }
  }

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

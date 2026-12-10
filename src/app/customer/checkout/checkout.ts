import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  effect,
  inject,
  resource,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../core/services/auth';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { NotificationService } from '../../shared/services/notification.service';
import { CountriesService } from '../../shared/services/countries.service';
import { LanguageService } from '../../shared/services/language.service';
import { CartState } from '../cart/cart-state';
import { OrderSummary } from '../cart/order-summary/order-summary';
import { CheckoutQuote, CheckoutState } from './checkout-state';
import { BagItems } from '../cart/bag-items/bag-items';
const required = [Validators.required, Validators.pattern(/.*\S.*/)];
@Component({
  selector: 'app-checkout',
  imports: [RouterLink, TranslatePipe, ReactiveFormsModule, FormFields, OrderSummary, BagItems],
  templateUrl: './checkout.html',
  providers: [CountriesService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Checkout {
  protected readonly bag = inject(CartState);
  protected readonly checkout = inject(CheckoutState);
  protected readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly notifications = inject(NotificationService);
  private readonly countriesService = inject(CountriesService);
  private readonly language = inject(LanguageService);
  protected readonly countries = resource({
    loader: ({ abortSignal }) => this.countriesService.activeCountries(abortSignal),
  });
  protected readonly countryOptions = computed(() => {
    const language = this.language.language();
    const names = new Intl.DisplayNames([language], { type: 'region' });
    return (this.countries.hasValue() ? this.countries.value() : [])
      .map((country) => ({
        value: country.isoCode,
        label: language === 'en' ? country.name : (names.of(country.isoCode) ?? country.name),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, language));
  });
  private readonly document = inject(DOCUMENT);
  private readonly activeFields = viewChild<FormFields>('activeFields');
  protected readonly step = signal(1);
  protected readonly completed = signal(0);
  protected readonly submitting = signal(false);
  protected readonly confirmation = signal<{ reference: number; quote: CheckoutQuote } | null>(
    null,
  );
  protected readonly error = signal('');
  canLeave(): boolean {
    return !this.submitting();
  }
  protected readonly contact = this.fb.group({
    name: ['', [...required, Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    phone: [
      '',
      [
        Validators.required,
        Validators.pattern(/^\+?[0-9][0-9 ()-]{5,38}$/),
        Validators.maxLength(40),
      ],
    ],
  });
  protected readonly address = this.fb.group({
    address: ['', [...required, Validators.maxLength(200)]],
    apartment: ['', Validators.maxLength(100)],
    city: ['', [...required, Validators.maxLength(100)]],
    region: ['', Validators.maxLength(100)],
    postal: ['', Validators.maxLength(30)],
    country: ['', [Validators.required, Validators.pattern(/^[A-Z]{2}$/)]],
    notes: ['', Validators.maxLength(1000)],
  });
  protected readonly contactFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'checkout-name',
      labelKey: 'CHECKOUT.NAME',
      placeholderKey: 'CHECKOUT.NAME_PLACEHOLDER',
      control: this.contact.controls.name,
      autocomplete: 'name',
      maxLength: 120,
      fullWidth: true,
    },
    {
      kind: 'input',
      id: 'checkout-email',
      labelKey: 'CHECKOUT.EMAIL',
      placeholderKey: 'CHECKOUT.EMAIL_PLACEHOLDER',
      control: this.contact.controls.email,
      type: 'email',
      autocomplete: 'email',
      maxLength: 254,
      hintKey: 'CHECKOUT.EMAIL_HINT',
    },
    {
      kind: 'input',
      id: 'checkout-phone',
      labelKey: 'CHECKOUT.PHONE',
      placeholderKey: 'CHECKOUT.PHONE_PLACEHOLDER',
      control: this.contact.controls.phone,
      type: 'tel',
      autocomplete: 'tel',
      maxLength: 40,
      hintKey: 'CHECKOUT.PHONE_HINT',
    },
  ];
  protected readonly addressFields = computed<readonly FormField[]>(() => [
    {
      kind: 'select',
      id: 'checkout-country',
      labelKey: 'CHECKOUT.COUNTRY',
      placeholderKey: 'CHECKOUT.COUNTRY_PLACEHOLDER',
      control: this.address.controls.country,
      options: this.countryOptions(),
      filter: true,
      loading: this.countries.isLoading(),
      fullWidth: true,
    },
    {
      kind: 'input',
      id: 'checkout-street',
      labelKey: 'CHECKOUT.STREET',
      placeholderKey: 'CHECKOUT.STREET_PLACEHOLDER',
      control: this.address.controls.address,
      autocomplete: 'address-line1',
      maxLength: 200,
      fullWidth: true,
    },
    {
      kind: 'input',
      id: 'checkout-apartment',
      labelKey: 'CHECKOUT.APARTMENT',
      placeholderKey: 'CHECKOUT.APARTMENT_PLACEHOLDER',
      control: this.address.controls.apartment,
      autocomplete: 'address-line2',
      optional: true,
      maxLength: 100,
      fullWidth: true,
    },
    {
      kind: 'input',
      id: 'checkout-city',
      labelKey: 'CHECKOUT.CITY',
      placeholderKey: 'CHECKOUT.CITY_PLACEHOLDER',
      control: this.address.controls.city,
      autocomplete: 'address-level2',
      maxLength: 100,
    },
    {
      kind: 'input',
      id: 'checkout-region',
      labelKey: 'CHECKOUT.REGION',
      placeholderKey: 'CHECKOUT.REGION_PLACEHOLDER',
      control: this.address.controls.region,
      autocomplete: 'address-level1',
      optional: true,
      maxLength: 100,
    },
    {
      kind: 'input',
      id: 'checkout-postal',
      labelKey: 'CHECKOUT.POSTAL',
      placeholderKey: 'CHECKOUT.POSTAL_PLACEHOLDER',
      control: this.address.controls.postal,
      autocomplete: 'postal-code',
      optional: true,
      maxLength: 30,
    },
    {
      kind: 'textarea',
      id: 'checkout-notes',
      labelKey: 'CHECKOUT.NOTES',
      placeholderKey: 'CHECKOUT.NOTES_PLACEHOLDER',
      control: this.address.controls.notes,
      optional: true,
      maxLength: 1000,
      fullWidth: true,
      rows: 3,
    },
  ]);
  protected readonly steps = [
    { number: 1, title: 'CHECKOUT.CONTACT' },
    { number: 2, title: 'CHECKOUT.ADDRESS' },
    { number: 3, title: 'CHECKOUT.DELIVERY_METHOD' },
    { number: 4, title: 'CHECKOUT.PAYMENT_METHOD' },
    { number: 5, title: 'CHECKOUT.REVIEW' },
  ];
  constructor() {
    let owner = this.auth.user()?.id ?? null;
    effect(() => {
      const next = this.auth.user()?.id ?? null;
      if (next !== owner) {
        owner = next;
        untracked(() => {
          this.contact.reset();
          this.address.reset();
          this.step.set(1);
          this.completed.set(0);
          this.confirmation.set(null);
          this.error.set('');
        });
      }
    });
  }
  @HostListener('window:beforeunload', ['$event'])
  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.submitting()) event.preventDefault();
  }
  protected edit(step: number): void {
    if (!this.submitting()) this.step.set(step);
  }
  protected openStep(step: number): void {
    if (this.submitting()) return;
    if (step > 1 && this.contact.invalid) {
      this.step.set(1);
      this.contact.markAllAsTouched();
      this.notifications.warn('CHECKOUT.REQUIRED');
      return;
    }
    if (
      step > 2 &&
      (this.address.invalid ||
        !this.countryOptions().some(
          (country) => country.value === this.address.controls.country.value,
        ))
    ) {
      this.step.set(2);
      this.address.markAllAsTouched();
      this.notifications.warn('CHECKOUT.REQUIRED');
      return;
    }
    if (
      step > 3 &&
      (!this.checkout.method() ||
        this.checkout.options.isLoading() ||
        this.checkout.options.error())
    ) {
      this.step.set(3);
      this.notifications.warn('CHECKOUT.DELIVERY_UNAVAILABLE');
      return;
    }
    if (step === 5 && this.completed() < 4) {
      this.step.set(4);
      return;
    }
    if (step === 3 && this.checkout.options.error()) this.checkout.options.reload();
    this.completed.update((value) => Math.max(value, step - 1));
    this.step.set(step);
  }
  protected countryName(): string {
    return (
      this.countryOptions().find((country) => country.value === this.address.controls.country.value)
        ?.label ?? this.address.controls.country.value
    );
  }
  protected next(): void {
    const current = this.step();
    const form = current === 1 ? this.contact : current === 2 ? this.address : null;
    form?.markAllAsTouched();
    if (form?.invalid) {
      this.activeFields()?.focusInvalid();
      this.notifications.warn('CHECKOUT.REQUIRED');
      return;
    }
    if (
      current === 2 &&
      !this.countryOptions().some(
        (country) => country.value === this.address.controls.country.value,
      )
    ) {
      this.address.controls.country.setErrors({ required: true });
      this.activeFields()?.focusInvalid();
      this.notifications.warn('CHECKOUT.REQUIRED');
      return;
    }
    if (
      current === 3 &&
      (!this.checkout.method() ||
        this.checkout.options.isLoading() ||
        this.checkout.options.error())
    ) {
      this.notifications.warn('CHECKOUT.DELIVERY_UNAVAILABLE');
      return;
    }
    this.completed.update((value) => Math.max(value, current));
    if (current === 2 && this.checkout.options.error()) this.checkout.options.reload();
    this.step.set(Math.min(current + 1, 5));
    this.document.getElementById('checkout-step-' + this.step())?.focus();
  }
  protected async submit(): Promise<void> {
    if (this.submitting() || !this.checkout.ready() || this.step() !== 5) return;
    if (this.contact.invalid || this.address.invalid) {
      this.step.set(this.contact.invalid ? 1 : 2);
      this.notifications.warn('CHECKOUT.REQUIRED');
      return;
    }
    const owner = this.auth.user()?.id ?? null;
    const revision = this.bag.requestKey();
    this.submitting.set(true);
    this.error.set('');
    this.contact.disable();
    this.address.disable();
    try {
      const result = await this.checkout.submit({
        ...this.contact.getRawValue(),
        ...this.address.getRawValue(),
      });
      if ((this.auth.user()?.id ?? null) !== owner || this.bag.requestKey() !== revision) return;
      this.confirmation.set(result);
      this.bag.clear();
      this.contact.reset();
      this.address.reset();
      this.notifications.success('CHECKOUT.RECEIVED', { params: { reference: result.reference } });
    } catch (error) {
      this.error.set(this.checkout.errorKey(error));
      this.notifications.error(this.checkout.errorKey(error));
      if (error instanceof Error && error.message === 'CONFIG_CHANGED')
        this.checkout.quote.reload();
    } finally {
      this.submitting.set(false);
      this.contact.enable();
      this.address.enable();
    }
  }
}

import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Dialog } from 'primeng/dialog';
import { TableModule } from 'primeng/table';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { TableSearch } from '../../shared/components/table-search/table-search';
import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
import { LanguageService } from '../../shared/services/language.service';
import { NotificationService } from '../../shared/services/notification.service';
import { Coupon, CouponError, CouponsService } from './coupons.service';

function localTime(value: string): string {
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
@Component({
  selector: 'app-coupons',
  imports: [
    TranslatePipe,
    ReactiveFormsModule,
    Dialog,
    TableModule,
    FormFields,
    TableSearch,
    Pagination,
  ],
  providers: [CouponsService],
  templateUrl: './coupons.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Coupons {
  private readonly service = inject(CouponsService);
  protected readonly language = inject(LanguageService);
  private readonly notifications = inject(NotificationService);
  private readonly document = inject(DOCUMENT);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly fieldsView = viewChild<FormFields>('editorFormFields');
  private trigger: HTMLElement | null = null;
  protected readonly query = signal({ search: '', page: 1, size: 10 });
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly searchFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'coupons-search',
      control: this.search,
      labelKey: 'ADMIN.COUPONS.SEARCH',
      placeholderKey: 'ADMIN.COUPONS.SEARCH',
      type: 'search',
      maxLength: 40,
      hideLabel: true,
      icon: 'pi-search',
    },
  ];
  protected readonly content = resource({
    params: () => this.query(),
    loader: ({ params, abortSignal }) =>
      this.service.load(params.search, params.page, params.size, abortSignal),
  });
  protected readonly rows = computed(() =>
    this.content.hasValue() ? this.content.value().items : [],
  );
  protected readonly total = computed(() =>
    this.content.hasValue() ? this.content.value().total : 0,
  );
  protected readonly dialog = signal(false);
  protected readonly editing = signal<Coupon | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly now = signal(Date.now());
  protected readonly form = this.fb.group({
    code: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]{1,40}$/)]],
    percentage: new FormControl<number | null>(null, [
      Validators.required,
      Validators.min(0.01),
      Validators.max(100),
    ]),
    minimum: [0, [Validators.required, Validators.min(0), Validators.max(9999999999.99)]],
    currency: ['', Validators.required],
    startsAt: ['', Validators.required],
    endsAt: [''],
    active: [true],
  });
  protected readonly editorFields = computed<readonly FormField[]>(() => {
    const currencies = new Set(this.content.hasValue() ? this.content.value().currencies : []);
    const current = this.editing();
    if (current) currencies.add(current.currency);
    return [
      {
        kind: 'input',
        id: 'coupon-code',
        labelKey: 'ADMIN.COUPONS.CODE',
        control: this.form.controls.code,
        maxLength: 40,
        direction: 'ltr',
        readOnly: !!current,
        fullWidth: true,
      },
      {
        kind: 'number',
        id: 'coupon-percentage',
        labelKey: 'ADMIN.COUPONS.PERCENTAGE',
        control: this.form.controls.percentage,
        min: 0.01,
        max: 100,
        step: 0.01,
      },
      {
        kind: 'select',
        id: 'coupon-currency',
        labelKey: 'ADMIN.COUPONS.CURRENCY',
        control: this.form.controls.currency,
        options: [...currencies].sort().map((value) => ({ value, label: value })),
      },
      {
        kind: 'number',
        id: 'coupon-minimum',
        labelKey: 'ADMIN.COUPONS.MINIMUM',
        control: this.form.controls.minimum,
        min: 0,
        max: 9999999999.99,
        step: 0.01,
        fullWidth: true,
      },
      {
        kind: 'input',
        id: 'coupon-start',
        labelKey: 'ADMIN.COUPONS.STARTS',
        control: this.form.controls.startsAt,
        type: 'datetime-local',
      },
      {
        kind: 'input',
        id: 'coupon-end',
        labelKey: 'ADMIN.COUPONS.ENDS',
        control: this.form.controls.endsAt,
        type: 'datetime-local',
        optional: true,
      },
      {
        kind: 'checkbox',
        id: 'coupon-active',
        labelKey: 'ADMIN.COUPONS.ENABLED',
        control: this.form.controls.active,
        fullWidth: true,
      },
    ];
  });
  constructor() {
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) => {
        this.query.update((query) => ({ ...query, search: search.trim(), page: 1 }));
      });
    const interval = setInterval(() => this.now.set(Date.now()), 30000);
    inject(DestroyRef).onDestroy(() => clearInterval(interval));
  }
  protected status(coupon: Coupon): string {
    if (!coupon.active) return 'STOPPED';
    if (coupon.endsAt && Date.parse(coupon.endsAt) <= this.now()) return 'EXPIRED';
    return Date.parse(coupon.startsAt) > this.now() ? 'SCHEDULED' : 'ACTIVE';
  }
  protected date(value: string | null): string {
    return value
      ? new Intl.DateTimeFormat(this.language.language(), {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(value))
      : '';
  }
  protected money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.language.language(), { style: 'currency', currency }).format(
      amount,
    );
  }
  protected percentage(value: number): string {
    return new Intl.NumberFormat(this.language.language(), {
      style: 'percent',
      maximumFractionDigits: 2,
    }).format(value / 100);
  }
  protected message(error: unknown): string {
    return error instanceof CouponError ? error.key : 'REQUEST_ERROR';
  }
  protected pageChanged(change: PaginationChange): void {
    this.query.update((query) => ({ ...query, page: change.page, size: change.pageSize }));
  }
  protected open(coupon: Coupon | null): void {
    if (this.busy()) return;
    const element = this.document.activeElement;
    this.trigger = element instanceof HTMLElement ? element : null;
    this.editing.set(coupon);
    this.error.set('');
    this.form.reset({
      code: coupon?.code ?? '',
      percentage: coupon?.percentage ?? null,
      minimum: coupon?.minimum ?? 0,
      currency:
        coupon?.currency ??
        (this.content.hasValue() ? (this.content.value().currencies[0] ?? '') : ''),
      startsAt: localTime(coupon?.startsAt ?? new Date().toISOString()),
      endsAt: coupon?.endsAt ? localTime(coupon.endsAt) : '',
      active: coupon?.active ?? true,
    });
    this.dialog.set(true);
  }
  protected close(): void {
    if (!this.busy()) this.dialog.set(false);
  }
  protected restoreFocus(): void {
    this.trigger?.focus({ preventScroll: true });
    this.trigger = null;
  }
  protected async save(): Promise<void> {
    if (this.busy()) return;
    this.error.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.fieldsView()?.focusInvalid();
      return;
    }
    const value = this.form.getRawValue();
    const starts = new Date(value.startsAt);
    const ends = value.endsAt ? new Date(value.endsAt) : null;
    if (
      !Number.isFinite(starts.getTime()) ||
      (ends && (!Number.isFinite(ends.getTime()) || ends <= starts))
    ) {
      this.error.set('DATES_INVALID');
      return;
    }
    if (
      value.percentage === null ||
      Math.round(value.percentage * 100) / 100 !== value.percentage ||
      Math.round(value.minimum * 100) / 100 !== value.minimum
    ) {
      this.error.set('INVALID');
      return;
    }
    this.busy.set(true);
    this.form.disable();
    try {
      await this.service.save(value.code.trim().toUpperCase(), this.editing()?.version ?? null, {
        percentage: value.percentage,
        minimum_subtotal: value.minimum,
        currency: value.currency,
        starts_at: starts.toISOString(),
        ends_at: ends?.toISOString() ?? null,
        is_active: value.active,
      });
      this.dialog.set(false);
      this.content.reload();
      this.notifications.success('ADMIN.COUPONS.SAVED');
    } catch (error) {
      this.error.set(this.message(error));
    } finally {
      this.form.enable();
      this.busy.set(false);
    }
  }
  protected async toggle(coupon: Coupon): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.service.save(coupon.code, coupon.version, {
        percentage: coupon.percentage,
        minimum_subtotal: coupon.minimum,
        currency: coupon.currency,
        starts_at: coupon.startsAt,
        ends_at: coupon.endsAt,
        is_active: !coupon.active,
      });
      this.content.reload();
      this.notifications.success('ADMIN.COUPONS.SAVED');
    } catch (error) {
      this.notifications.error('ADMIN.COUPONS.' + this.message(error));
      if (error instanceof CouponError && error.key === 'CONFLICT') this.content.reload();
    } finally {
      this.busy.set(false);
    }
  }
}

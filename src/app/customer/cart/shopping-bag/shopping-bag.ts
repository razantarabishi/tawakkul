import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NotificationService } from '../../../shared/services/notification.service';
import { ReactiveFormsModule, FormControl, FormGroup, Validators } from '@angular/forms';
import { AuthService } from '../../../core/services/auth';
import { SupabaseService } from '../../../core/services/supabase';
import { CartState } from '../cart-state';
import { MEASUREMENTS } from '../../../shared/models/tailoring';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AutoFocus } from 'primeng/autofocus';
import { Drawer } from 'primeng/drawer';
import { LanguageService } from '../../../shared/services/language.service';

@Component({
  selector: 'app-shopping-bag',
  imports: [ReactiveFormsModule, AutoFocus, Drawer, RouterLink, TranslatePipe],
  templateUrl: './shopping-bag.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingBag {
  readonly collectionRoute = input<string>();
  protected readonly bag = inject(CartState);
  protected readonly auth = inject(AuthService);
  private readonly client = inject(SupabaseService).client;
  private readonly document = inject(DOCUMENT);
  private readonly notifications = inject(NotificationService);
  protected readonly fields = MEASUREMENTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly reference = signal<number | null>(null);
  protected readonly contact = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(120), Validators.pattern(/.*\S.*/)],
    }),
    phone: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(40), Validators.pattern(/.*\S.*/)],
    }),
    address: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(500), Validators.pattern(/.*\S.*/)],
    }),
  });
  constructor() {
    effect(() => {
      if (!this.bag.openRequested()) return;
      untracked(() => {
        this.bag.openRequested.set(false);
        const active = this.document.activeElement;
        this.open(active instanceof HTMLElement ? active : null);
      });
    });
    let previousOwner: string | null | undefined;
    effect(() => {
      const owner = this.auth.user()?.id ?? null;
      if (owner === previousOwner) return;
      previousOwner = owner;
      untracked(() => {
        this.contact.reset();
        this.reference.set(null);
        this.error.set(null);
      });
    });
  }
  protected money(value: number, currency: string): string {
    return new Intl.NumberFormat(this.languageService.language(), {
      style: 'currency',
      currency,
    }).format(value);
  }
  protected async submit(): Promise<void> {
    this.contact.markAllAsTouched();
    if (this.busy() || this.contact.invalid || !this.auth.user() || !this.bag.lines().length)
      return;
    this.busy.set(true);
    this.bag.pending.set(true);
    this.error.set(null);
    const owner = this.auth.user()?.id;
    const lines = this.bag.lines();
    const key = this.bag.requestKey();
    try {
      const { data, error } = await this.client.rpc('submit_tailoring_order', {
        p_key: key,
        p_contact: this.contact.getRawValue(),
        p_items: lines.map((line) => ({
          variant_id: line.variant.id,
          custom_size: line.tailoring !== null,
          quantity: line.quantity,
          expected_price: line.variant.price,
          measurements: line.tailoring?.values ?? null,
          notes: line.tailoring?.notes ?? '',
        })),
      });
      if (error) {
        if (owner === this.auth.user()?.id) this.error.set(this.submissionError(error));
        return;
      }
      if (typeof data !== 'number' || !Number.isSafeInteger(data) || data < 1)
        throw new Error('Invalid order confirmation.');
      if (owner === this.auth.user()?.id && key === this.bag.requestKey()) {
        this.reference.set(data);
        this.notifications.success('TAILOR.RECEIVED', { params: { reference: data } });
        this.bag.clear();
        this.contact.reset();
      }
    } catch {
      if (owner === this.auth.user()?.id) this.error.set('TAILOR.SUBMIT_ERROR');
    } finally {
      this.busy.set(false);
      this.bag.pending.set(false);
    }
  }

  private submissionError(error: { readonly code: string; readonly message: string }): string {
    if (
      error.code === 'PGRST202' ||
      error.code === '42883' ||
      /Measurements only allowed for Custom Size/.test(error.message)
    )
      return 'TAILOR.SUBMIT_SETUP';
    if (/Price changed/.test(error.message)) return 'TAILOR.SUBMIT_PRICE';
    if (/Insufficient availability|Variant unavailable/.test(error.message))
      return 'TAILOR.SUBMIT_STOCK';
    if (/Select the configured custom variant/.test(error.message)) return 'TAILOR.SUBMIT_VARIANT';
    if (error.code === '42501' || /Sign in required/.test(error.message))
      return 'TAILOR.SUBMIT_AUTH';
    return 'TAILOR.SUBMIT_ERROR';
  }

  private readonly languageService = inject(LanguageService);
  protected readonly direction = this.languageService.direction;
  protected readonly emptyCount = computed(() =>
    this.languageService.formatInteger(this.bag.count()),
  );
  protected readonly visible = signal(false);
  protected readonly drawerAttributes = {
    root: {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'shopping-bag-title',
    },
  };

  private trigger: HTMLElement | null = null;

  open(trigger: HTMLElement | null): void {
    this.trigger = trigger;
    if (this.bag.lines().length) this.reference.set(null);
    this.visible.set(true);
  }

  protected setVisible(visible: boolean): void {
    this.visible.set(visible);
    if (!visible) {
      this.trigger?.focus({ preventScroll: true });
      this.trigger = null;
    }
  }
}

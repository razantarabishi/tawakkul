import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  effect,
  inject,
  input,
} from '@angular/core';
import { ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Select } from 'primeng/select';
import { LanguageService } from '../../services/language.service';
import { FormField } from './form-field';

@Component({
  selector: 'app-form-fields',
  imports: [ReactiveFormsModule, TranslatePipe, Select],
  templateUrl: './form-fields.html',
  host: { class: 'block min-w-0' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FormFields {
  readonly fields = input.required<readonly FormField[]>();
  readonly columns = input<1 | 2>(2);
  private readonly document = inject(DOCUMENT);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);

  protected readonly renderedFields = computed(() => {
    this.language.language();
    return this.fields().map((field) =>
      field.kind === 'select'
        ? {
            ...field,
            translatedOptions: field.options.map((option) => ({
              ...option,
              label: this.translate.instant(option.label),
            })),
          }
        : field,
    );
  });

  constructor() {
    effect((onCleanup) => {
      // Reactive-form controls are not signals. Include touched/status events so
      // parent markAllAsTouched(), reset() and disable() work with OnPush/zoneless.
      const subscriptions = this.fields().map((field) =>
        field.control.events.subscribe(() => this.changeDetector.markForCheck()),
      );
      onCleanup(() => subscriptions.forEach((subscription) => subscription.unsubscribe()));
    });
  }

  focus(fieldId = this.fields().find((field) => field.control.enabled)?.id): void {
    if (fieldId) this.document.getElementById(fieldId)?.focus();
  }

  focusInvalid(): void {
    const field = this.fields().find((field) => field.control.invalid);
    if (field) this.focus(field.id);
  }

  protected required(field: FormField): boolean {
    return (
      field.control.hasValidator(Validators.required) ||
      field.control.hasValidator(Validators.requiredTrue)
    );
  }

  protected invalid(field: FormField): boolean {
    return field.control.touched && field.control.invalid;
  }

  protected errorKey(field: FormField): string {
    const error = Object.keys(field.control.errors ?? {})[0];
    return (
      (error ? field.errorKeys?.[error] : undefined) ??
      field.errorKey ??
      (error === 'required'
        ? 'FORM.REQUIRED'
        : error === 'email'
          ? 'FORM.INVALID_EMAIL'
          : 'FORM.INVALID')
    );
  }

  protected describedBy(field: FormField): string | null {
    const ids = [
      field.hintKey ? `${field.id}-hint` : '',
      this.invalid(field) ? `${field.id}-error` : '',
    ].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  }
}

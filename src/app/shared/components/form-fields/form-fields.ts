import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Select } from 'primeng/select';
import { LanguageService } from '../../services/language.service';
import {
  CheckboxGroupField,
  FileField,
  FormField,
  FormFieldSize,
  SelectFieldOption,
} from './form-field';

@Component({
  selector: 'app-form-fields',
  imports: [ReactiveFormsModule, TranslatePipe, Select],
  templateUrl: './form-fields.html',
  host: { class: 'block min-w-0' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FormFields {
  readonly selectAction = output<string>();
  protected readonly visiblePasswords = signal<ReadonlySet<string>>(new Set());

  hidePasswords(): void {
    this.visiblePasswords.set(new Set());
  }

  protected togglePassword(id: string): void {
    this.visiblePasswords.update((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  readonly fields = input.required<readonly FormField[]>();
  readonly columns = input<1 | 2>(2);
  readonly size = input<FormFieldSize>('md');
  private readonly document = inject(DOCUMENT);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);

  protected readonly renderedFields = computed(() => {
    this.language.language();
    return this.fields().map((field) =>
      field.kind === 'select' || field.kind === 'checkbox-group'
        ? {
            ...field,
            translatedOptions: field.options.map((option) => ({
              ...option,
              label: this.translate.instant(option.label, option.params),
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

  protected fieldSize(field: FormField): FormFieldSize {
    return field.size ?? this.size();
  }

  protected controlSizeClass(field: FormField): string {
    if (field.kind === 'checkbox' && this.fieldSize(field) === 'md') return 'min-h-12 text-sm';
    switch (this.fieldSize(field)) {
      case 'sm':
        return 'min-h-11 rounded-md text-sm';
      case 'lg':
        return 'min-h-14 text-lg';
      default:
        return 'min-h-12 text-base';
    }
  }

  protected selectSizeClass(field: FormField): string {
    switch (this.fieldSize(field)) {
      case 'sm':
        return 'min-h-11! rounded-md! text-sm!';
      case 'lg':
        return 'min-h-14! rounded-none! text-lg!';
      default:
        return 'min-h-12! rounded-none! text-base!';
    }
  }

  protected toggleOption(event: Event, field: CheckboxGroupField, option: SelectFieldOption): void {
    if (!(event.target instanceof HTMLInputElement) || field.control.disabled || option.disabled)
      return;
    const current = field.control.value;
    field.control.setValue(
      event.target.checked
        ? [...new Set([...current, option.value])]
        : current.filter((value) => value !== option.value),
    );
    field.control.markAsDirty();
    field.control.markAsTouched();
  }

  protected chooseFiles(event: Event, field: FileField): void {
    if (!(event.target instanceof HTMLInputElement) || field.control.disabled) return;
    field.control.setValue(Array.from(event.target.files ?? []));
    field.control.markAsDirty();
    field.control.markAsTouched();
    // Allow picking the same file again after a failed upload.
    event.target.value = '';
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

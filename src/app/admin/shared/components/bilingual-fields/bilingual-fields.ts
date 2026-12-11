import { ChangeDetectionStrategy, Component, computed, input, viewChildren } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FormField } from '../../../../shared/components/form-fields/form-field';
import { FormFields } from '../../../../shared/components/form-fields/form-fields';

@Component({
  selector: 'app-admin-bilingual-fields',
  imports: [FormFields, TranslatePipe],
  templateUrl: './bilingual-fields.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BilingualFields {
  private readonly forms = viewChildren(FormFields);
  focusInvalid(): void {
    this.forms()
      .find((form) => form.fields().some((field) => field.control.invalid))
      ?.focusInvalid();
  }
  readonly fields = input.required<readonly FormField[]>();
  protected readonly translations = computed(() =>
    (['en', 'ar'] as const).map((locale) => ({
      locale,
      fields: this.fields().filter(
        (field) => field.direction === (locale === 'ar' ? 'rtl' : 'ltr') && !field.fullWidth,
      ),
    })),
  );
  protected readonly shared = computed(() =>
    this.fields().filter((field) => !field.direction || field.fullWidth),
  );
}

import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { ImageUpload } from '../../shared/components/image-upload/image-upload';
import type { AppLanguage } from '../../../shared/services/language.service';
import { PRODUCT_INFORMATION_FIELDS } from '../../../shared/models/product-information';
import { createProductPageForm, PRODUCT_EDITORIAL_FIELDS } from '../product-page-content';

const PREFIX = 'ADMIN.PRODUCT_CONTENT.';

@Component({
  selector: 'app-product-content-fields',
  imports: [FormFields, ImageUpload, TranslatePipe],
  templateUrl: './product-content-fields.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductContentFields {
  readonly group = input.required<ReturnType<typeof createProductPageForm>>();
  readonly saving = input.required<boolean>();
  readonly uploadBusy = output<boolean>();
  protected readonly locale = signal<AppLanguage>('en');
  protected readonly languages = ['en', 'ar'] as const;
  protected readonly information = computed(() =>
    PRODUCT_INFORMATION_FIELDS.map((name) =>
      this.textField(
        name,
        name.toUpperCase(),
        this.group().controls.information.controls[name].controls[this.locale()],
        3000,
        true,
      ),
    ),
  );
  protected readonly editorial = computed(() =>
    PRODUCT_EDITORIAL_FIELDS.map((name) =>
      this.textField(
        name,
        name.toUpperCase(),
        this.group().controls.editorial.controls[name].controls[this.locale()],
        name === 'body' ? 3000 : name === 'note' ? 2000 : 200,
        name === 'body' || name === 'note',
      ),
    ),
  );
  protected readonly images = computed(() =>
    this.group().controls.editorial.controls.images.controls.map((image, index) => ({
      number: index + 1,
      label: PREFIX + (index === 0 ? 'FIRST_IMAGE' : 'SECOND_IMAGE'),
      url: image.controls.url,
      alt: [this.textField('alt-' + index, 'ALT', image.controls.alt.controls[this.locale()], 300)],
      callouts: image.controls.callouts.controls.map((callout, position) => ({
        number: position + 1,
        fields: [
          this.textField(
            'callout-title-' + index + '-' + position,
            'CALLOUT_TITLE',
            callout.controls.title.controls[this.locale()],
            120,
          ),
          this.textField(
            'callout-body-' + index + '-' + position,
            'CALLOUT_BODY',
            callout.controls.body.controls[this.locale()],
            300,
          ),
        ],
      })),
    })),
  );

  private textField(
    id: string,
    label: string,
    control: FormControl<string>,
    maxLength: number,
    multiline = false,
  ): FormField {
    return {
      kind: multiline ? 'textarea' : 'input',
      id: 'product-content-' + id + '-' + this.locale(),
      labelKey: PRODUCT_INFORMATION_FIELDS.some((field) => field.toUpperCase() === label)
        ? 'PRODUCT_INFORMATION.' + label
        : PREFIX + label,
      placeholderKey: PREFIX + label + '_PLACEHOLDER',
      control,
      maxLength,
      direction: this.locale() === 'ar' ? 'rtl' : 'ltr',
      rows: 3,
    };
  }
}

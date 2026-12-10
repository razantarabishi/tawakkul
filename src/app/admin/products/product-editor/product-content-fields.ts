import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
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
  protected readonly languages = ['en', 'ar'] as const;
  protected information(locale: AppLanguage): readonly FormField[] {
    return PRODUCT_INFORMATION_FIELDS.map((name) =>
      this.textField(
        locale,
        name,
        name.toUpperCase(),
        this.group().controls.information.controls[name].controls[locale],
        3000,
        true,
      ),
    );
  }
  protected editorial(locale: AppLanguage): readonly FormField[] {
    return PRODUCT_EDITORIAL_FIELDS.map((name) =>
      this.textField(
        locale,
        name,
        name.toUpperCase(),
        this.group().controls.editorial.controls[name].controls[locale],
        name === 'body' ? 3000 : name === 'note' ? 2000 : 200,
        name === 'body' || name === 'note',
      ),
    );
  }
  protected readonly images = computed(() =>
    this.group().controls.editorial.controls.images.controls.map((image, index) => ({
      number: index + 1,
      label: PREFIX + (index === 0 ? 'FIRST_IMAGE' : 'SECOND_IMAGE'),
      url: image.controls.url,
      translations: this.languages.map((locale) => ({
        locale,
        alt: [
          this.textField(locale, 'alt-' + index, 'ALT', image.controls.alt.controls[locale], 300),
        ],
        callouts: image.controls.callouts.controls.map((callout, position) => ({
          number: position + 1,
          fields: [
            this.textField(
              locale,
              'callout-title-' + index + '-' + position,
              'CALLOUT_TITLE',
              callout.controls.title.controls[locale],
              120,
            ),
            this.textField(
              locale,
              'callout-body-' + index + '-' + position,
              'CALLOUT_BODY',
              callout.controls.body.controls[locale],
              300,
            ),
          ],
        })),
      })),
    })),
  );

  private textField(
    locale: AppLanguage,
    id: string,
    label: string,
    control: FormControl<string>,
    maxLength: number,
    multiline = false,
  ): FormField {
    return {
      kind: multiline ? 'textarea' : 'input',
      id: 'product-content-' + id + '-' + locale,
      labelKey: PRODUCT_INFORMATION_FIELDS.some((field) => field.toUpperCase() === label)
        ? 'PRODUCT_INFORMATION.' + label
        : PREFIX + label,
      placeholderKey: PREFIX + label + '_PLACEHOLDER',
      control,
      maxLength,
      direction: locale === 'ar' ? 'rtl' : 'ltr',
      rows: 3,
    };
  }
}

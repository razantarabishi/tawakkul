import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  resource,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { AppLanguage, LanguageService } from '../../../shared/services/language.service';
import { ImageUpload } from '../../shared/components/image-upload/image-upload';
import {
  KIDS_COPY_SECTIONS,
  KIDS_IMAGES,
  KIDS_TEXT_FIELDS,
  KidsEditorService,
} from './kids-editor.service';

const PREFIX = 'ADMIN.KIDS_EDITOR.';

@Component({
  selector: 'app-kids-editor',
  imports: [FormFields, ImageUpload, ReactiveFormsModule, RouterLink, TranslatePipe],
  templateUrl: './kids-editor.html',
  providers: [KidsEditorService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KidsEditor {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly service = inject(KidsEditorService);
  private readonly document = inject(DOCUMENT);
  private readonly translate = inject(TranslateService);
  protected readonly locale = signal<AppLanguage>(inject(LanguageService).language());
  protected readonly locales = [
    { code: 'en', label: 'ENGLISH' },
    { code: 'ar', label: 'ARABIC' },
  ] as const;
  protected readonly saving = signal(false);
  protected readonly uploads = signal(0);
  protected readonly message = signal('');
  protected readonly error = signal('');
  protected readonly editingSaved = signal(false);
  protected readonly page = resource({
    params: () => this.locale(),
    loader: ({ params, abortSignal }) => this.service.load(params, abortSignal),
  });
  protected readonly form = this.fb.group({
    values: this.fb.record<string>({}),
    published: this.fb.control(false),
  });
  protected readonly sections = KIDS_COPY_SECTIONS.map((section) => ({
    key: section.key,
    fields: section.fields.map((field): FormField => {
      const optional = field === 'story_note';
      const short =
        field === 'title' ||
        field === 'inspiration' ||
        field === 'coordinated' ||
        field === 'side_by_side';
      const maxLength = optional ? 2000 : 10000;
      const control = this.fb.control('', [
        Validators.maxLength(maxLength),
        ...(optional ? [] : [Validators.pattern(/\S/)]),
      ]);
      this.form.controls.values.addControl(field, control);
      const label = PREFIX + field.toUpperCase();
      return {
        kind: short ? 'input' : 'textarea',
        id: 'kids-' + field,
        labelKey: label,
        placeholderKey: label + '_PLACEHOLDER',
        control,
        optional,
        maxLength,
        rows: field === 'story' || field === 'story_detail' ? 4 : 2,
      };
    }),
  }));
  protected readonly images = KIDS_IMAGES.map((image) => {
    const url = this.fb.control('');
    const alt = this.fb.control('');
    this.form.controls.values.addControl(image.url, url);
    this.form.controls.values.addControl(image.alt, alt);
    const fields: readonly FormField[] = [
      {
        kind: 'input',
        id: 'kids-' + image.alt,
        labelKey: PREFIX + 'IMAGE_ALT',
        placeholderKey: PREFIX + 'IMAGE_ALT_PLACEHOLDER',
        control: alt,
        optional: true,
      },
    ];
    return { key: image.key, name: image.url, url, fields };
  });
  protected readonly status: readonly FormField[] = [
    {
      kind: 'checkbox',
      id: 'kids-published',
      labelKey: PREFIX + 'PUBLISHED',
      control: this.form.controls.published,
    },
  ];

  constructor() {
    effect(() => {
      if (!this.page.hasValue()) return;
      const page = this.page.value();
      const images = Object.fromEntries(KIDS_IMAGES.map(({ url }) => [url, page.values[url]]));
      this.editingSaved.set(false);
      this.form.reset({ values: images, published: page.published });
    });
  }

  protected loadSavedText(): void {
    if (!this.page.hasValue() || this.editingSaved()) return;
    const { values } = this.page.value();
    const controls = this.form.controls.values.controls;
    for (const field of KIDS_TEXT_FIELDS) {
      if (!controls[field].dirty) controls[field].setValue(values[field]);
    }
    this.editingSaved.set(true);
  }

  canLeave(): boolean {
    if (this.saving() || this.uploads()) return false;
    return (
      !this.form.dirty ||
      !!this.document.defaultView?.confirm(this.translate.instant(PREFIX + 'DISCARD'))
    );
  }

  protected selectLocale(locale: AppLanguage): void {
    if (locale === this.locale() || !this.canLeave()) return;
    this.form.markAsPristine();
    this.error.set('');
    this.message.set('');
    this.locale.set(locale);
  }

  protected uploadBusy(busy: boolean): void {
    this.uploads.update((count) => count + (busy ? 1 : -1));
  }

  protected async save(): Promise<void> {
    if (!this.page.hasValue() || this.saving() || this.uploads()) return;
    this.error.set('');
    this.message.set('');
    const controls = this.form.controls.values.controls;
    if (this.editingSaved()) {
      for (const section of KIDS_COPY_SECTIONS) {
        for (const field of section.fields) {
          const control = controls[field];
          if (field !== 'story_note' && control.dirty && !control.value.trim()) {
            control.setErrors({ required: true });
          }
        }
      }
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set('INVALID');
      return;
    }
    if (!this.form.dirty) return;
    const latest = this.page.value();
    const published = this.form.controls.published.value;
    const changes = Object.fromEntries(
      Object.entries(controls)
        .filter(
          ([field, control]) =>
            control.dirty &&
            (control.value.trim() ||
              this.editingSaved() ||
              KIDS_IMAGES.some(({ url }) => url === field)),
        )
        .map(([field, control]) => [field, control.value.trim()]),
    );
    if (Object.keys(changes).length === 0 && published === latest.published) return;
    this.saving.set(true);
    this.form.disable();
    try {
      const updated = await this.service.save(latest.locale, latest.version, changes, published);
      if (!updated) {
        this.error.set('CONFLICT');
        return;
      }
      this.page.set({
        ...latest,
        values: { ...latest.values, ...changes },
        published,
        version: updated,
      });
      this.form.markAsPristine();
      this.message.set('SAVED');
    } catch {
      this.error.set('SAVE_ERROR');
    } finally {
      this.form.enable();
      this.saving.set(false);
    }
  }
}

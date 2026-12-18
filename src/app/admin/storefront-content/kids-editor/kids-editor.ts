import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  resource,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { AppLanguage } from '../../../shared/services/language.service';
import { ImageUpload } from '../../shared/components/image-upload/image-upload';
import {
  KIDS_COPY_SECTIONS,
  KIDS_IMAGES,
  KIDS_TEXT_FIELDS,
  KidsEditorService,
} from './kids-editor.service';
import { AdminConfirm } from '../../shared/services/admin-confirm';

const PREFIX = 'ADMIN.KIDS_EDITOR.';
const LANGUAGES = ['en', 'ar'] as const;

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
  private readonly dialogs = inject(AdminConfirm);
  private readonly translate = inject(TranslateService);
  private readonly versions: Partial<Record<AppLanguage, string>> = {};
  protected readonly locale = signal<AppLanguage>('en');
  protected readonly activeSection = signal('HERO');
  protected readonly saving = signal(false);
  protected readonly uploads = signal(0);
  protected readonly message = signal('');
  protected readonly error = signal('');
  protected readonly editingSaved = signal(false);
  protected readonly page = resource({
    loader: ({ abortSignal }) =>
      Promise.all(LANGUAGES.map((locale) => this.service.load(locale, abortSignal))),
  });
  protected readonly form = this.fb.group({
    values: this.fb.record<string>({}),
    published: this.fb.group({ en: false, ar: false }),
  });
  protected readonly sections = KIDS_COPY_SECTIONS.map((section) => {
    const fields = section.fields.flatMap((field) =>
      LANGUAGES.map((locale): FormField => {
        const optional = field === 'story_note';
        const short = ['title', 'inspiration', 'coordinated', 'side_by_side'].includes(field);
        const maxLength = optional ? 2000 : 10000;
        const control = this.fb.control('', [
          Validators.maxLength(maxLength),
          ...(optional ? [] : [Validators.pattern(/\S/)]),
        ]);
        this.form.controls.values.addControl(locale + '_' + field, control);
        return {
          kind: short ? 'input' : 'textarea',
          id: 'kids-' + locale + '-' + field,
          labelKey: PREFIX + field.toUpperCase() + '_' + locale.toUpperCase(),
          placeholderKey: PREFIX + field.toUpperCase() + '_PLACEHOLDER',
          direction: locale === 'ar' ? 'rtl' : 'ltr',
          control,
          optional,
          maxLength,
          rows: field === 'story' || field === 'story_detail' ? 4 : 2,
        };
      }),
    );
    return {
      key: section.key,
      translations: LANGUAGES.map((locale) => ({
        locale,
        fields: fields.filter((field) => field.direction === (locale === 'ar' ? 'rtl' : 'ltr')),
      })),
    };
  });
  protected readonly images = KIDS_IMAGES.map((image) => {
    const url = this.fb.control('');
    for (const locale of LANGUAGES) {
      this.form.controls.values.addControl(locale + '_' + image.url, this.fb.control(''));
      this.form.controls.values.addControl(locale + '_' + image.alt, this.fb.control(''));
    }
    url.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      for (const locale of LANGUAGES) {
        const control = this.form.controls.values.controls[locale + '_' + image.url];
        control.setValue(value);
        control.markAsDirty();
      }
      this.form.markAsDirty();
    });
    return { key: image.key, field: image.url, url, labelKey: PREFIX + image.key };
  });
  protected readonly status: readonly FormField[] = LANGUAGES.map((locale) => ({
    kind: 'checkbox',
    id: 'kids-published-' + locale,
    labelKey: PREFIX + 'PUBLISHED_' + locale.toUpperCase(),
    control: this.form.controls.published.controls[locale],
  }));

  constructor() {
    effect(() => {
      if (!this.page.hasValue()) return;
      const pages = this.page.value();
      const images: Record<string, string> = {};
      for (const page of pages) {
        this.versions[page.locale] = page.version;
        for (const image of KIDS_IMAGES)
          images[page.locale + '_' + image.url] = page.values[image.url];
      }
      for (const image of this.images) {
        image.url.setValue(images['en_' + image.field] || images['ar_' + image.field] || '', {
          emitEvent: false,
        });
      }
      this.editingSaved.set(false);
      this.form.reset({
        values: images,
        published: {
          en: pages.find((page) => page.locale === 'en')?.published ?? false,
          ar: pages.find((page) => page.locale === 'ar')?.published ?? false,
        },
      });
    });
  }

  protected loadSavedText(): void {
    if (!this.page.hasValue() || this.editingSaved()) return;
    for (const page of this.page.value()) {
      for (const field of KIDS_TEXT_FIELDS) {
        const control = this.form.controls.values.controls[page.locale + '_' + field];
        if (!control.dirty) control.setValue(page.values[field]);
      }
    }
    this.editingSaved.set(true);
  }

  canLeave(): boolean | Promise<boolean> {
    if (this.saving() || this.uploads()) return false;
    return !this.form.dirty || this.dialogs.leave();
  }

  protected uploadBusy(busy: boolean): void {
    this.uploads.update((count) => count + (busy ? 1 : -1));
  }

  protected async save(): Promise<void> {
    if (!this.page.hasValue() || this.saving() || this.uploads()) return;
    this.error.set('');
    this.message.set('');
    const controls = this.form.controls.values.controls;
    for (const image of this.images) {
      for (const locale of LANGUAGES) {
        const control = controls[locale + '_' + image.field];
        if (control.value !== image.url.value) {
          control.setValue(image.url.value);
          control.markAsDirty();
        }
      }
    }
    if (this.editingSaved()) {
      for (const locale of LANGUAGES) {
        for (const section of KIDS_COPY_SECTIONS) {
          for (const field of section.fields) {
            const control = controls[locale + '_' + field];
            if (field !== 'story_note' && control.dirty && !control.value.trim())
              control.setErrors({ required: true });
          }
        }
      }
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      for (const section of this.sections) {
        const translation = section.translations.find((item) =>
          item.fields.some((field) => field.control.invalid),
        );
        if (translation) {
          this.activeSection.set(section.key);
          this.locale.set(translation.locale);
          break;
        }
      }
      this.error.set('INVALID');
      return;
    }
    if (!this.form.dirty) return;
    this.saving.set(true);
    this.form.disable();
    try {
      for (const page of this.page.value()) {
        const locale = page.locale;
        const publishedControl = this.form.controls.published.controls[locale];
        const entries = Object.entries(controls).filter(([key]) => key.startsWith(locale + '_'));
        const changes = Object.fromEntries(
          entries
            .filter(
              ([key, control]) =>
                control.dirty &&
                (control.value.trim() ||
                  this.editingSaved() ||
                  KIDS_IMAGES.some(({ url }) => key === locale + '_' + url)),
            )
            .map(([key, control]) => [key.slice(3), control.value.trim()]),
        );
        if (!Object.keys(changes).length && !publishedControl.dirty) continue;
        const updated = await this.service.save(
          locale,
          this.versions[locale] ?? page.version,
          changes,
          publishedControl.value,
        );
        if (!updated) {
          this.error.set('CONFLICT');
          return;
        }
        this.versions[locale] = updated;
        for (const [, control] of entries) control.markAsPristine();
        publishedControl.markAsPristine();
      }
      this.form.markAsPristine();
      this.message.set('SAVED');
      this.page.reload();
    } catch {
      this.error.set('SAVE_ERROR');
    } finally {
      this.form.enable();
      this.saving.set(false);
    }
  }
}

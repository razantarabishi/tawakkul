import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  resource,
  signal,
  untracked,
} from '@angular/core';
import {
  FormArray,
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { StorySection, StoryImage } from '../../../shared/models/story-content';
import { NotificationService } from '../../../shared/services/notification.service';
import { ImageUpload } from '../../shared/components/image-upload/image-upload';
import { STORY_LOCALES, StoryAdminPage, StoryAdminService } from './story-admin.service';
import { AdminConfirm } from '../../shared/services/admin-confirm';

const fb = new FormBuilder().nonNullable;
const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
const headingLines =
  (minimum: number): ValidatorFn =>
  (control) => {
    const value: unknown = control.value;
    const count = typeof value === 'string' ? lines(value).length : 0;
    return count >= minimum && count <= 6 ? null : { headingLines: true };
  };
function imageGroup(image?: StoryImage, blank = false) {
  return fb.group({
    alt: [blank ? '' : (image?.alt ?? ''), Validators.maxLength(1000)],
  });
}
function sectionCopy(
  section?: StorySection,
  visible = true,
  blank = false,
  imageCount = section?.images.length ?? 0,
) {
  return fb.group({
    label: [
      blank ? '' : (section?.label ?? ''),
      [Validators.pattern(/\S/), Validators.maxLength(160)],
    ],
    title: [
      blank ? '' : (section?.titleLines.join('\n') ?? ''),
      [Validators.maxLength(3000), headingLines(0)],
    ],
    body: [blank ? '' : (section?.body ?? ''), Validators.maxLength(10000)],
    note: [blank ? '' : (section?.note ?? ''), Validators.maxLength(2000)],
    ctaLabel: [blank ? '' : (section?.ctaLabel ?? ''), Validators.maxLength(160)],
    ctaRoute: [blank ? '' : (section?.ctaRoute ?? ''), Validators.pattern(/^\/[^/\s][^\s]*$/)],
    visible,
    images: new FormArray(
      Array.from({ length: imageCount }, (_, index) => imageGroup(section?.images[index], blank)),
    ),
  });
}
function sectionGroup(
  key: string,
  en?: StorySection,
  ar?: StorySection,
  enVisible = true,
  arVisible = true,
  blank = false,
) {
  const imageCount = Math.max(en?.images.length ?? 0, ar?.images.length ?? 0);
  return fb.group({
    key,
    layout: en?.layout ?? ar?.layout ?? 'image-text',
    images: new FormArray(
      Array.from({ length: imageCount }, (_, index) =>
        fb.control(en?.images[index]?.url || ar?.images[index]?.url || ''),
      ),
    ),
    en: sectionCopy(en, enVisible, blank, imageCount),
    ar: sectionCopy(ar, arVisible, blank, imageCount),
  });
}
function pageGroup(page?: StoryAdminPage) {
  return fb.group({
    title: [
      page?.content.titleLines.join('\n') ?? '',
      [Validators.maxLength(3000), headingLines(0)],
    ],
    closing: [
      page?.content.closingLines.join('\n') ?? '',
      [Validators.maxLength(3000), headingLines(0)],
    ],
    hero: imageGroup(page?.content.hero),
    published: page?.published ?? false,
  });
}
type SectionGroup = ReturnType<typeof sectionGroup>;
@Component({
  selector: 'app-story-editor',
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe, DialogModule, FormFields, ImageUpload],
  providers: [StoryAdminService],
  templateUrl: './story-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StoryEditor {
  private readonly service = inject(StoryAdminService);
  private readonly notifications = inject(NotificationService);
  private readonly document = inject(DOCUMENT);
  private readonly dialogs = inject(AdminConfirm);
  private readonly translate = inject(TranslateService);
  protected readonly locales = STORY_LOCALES;
  protected readonly locale = signal<'en' | 'ar'>('en');
  protected readonly activeView = signal<'page' | 'sections'>('page');
  protected readonly sections = new FormArray<SectionGroup>([]);
  protected readonly form = fb.group({
    heroUrl: '',
    en: pageGroup(),
    ar: pageGroup(),
    sections: this.sections,
  });
  protected readonly state = resource({
    loader: ({ abortSignal }) => this.service.load(abortSignal),
  });
  protected readonly saving = signal(false);
  protected readonly uploads = signal(0);
  protected readonly error = signal('');
  protected readonly success = signal('');
  protected readonly pendingRemoval = signal<SectionGroup | null>(null);
  protected readonly expandedKey = signal('');
  protected readonly editingSaved = signal(false);
  private removalTrigger: HTMLElement | null = null;
  private readonly cache = new WeakMap<object, readonly FormField[]>();
  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.form.dirty && !this.saving()) this.success.set('');
    });
    effect(() => {
      if (!this.state.hasValue()) return;
      const saved = this.state.value();
      untracked(() => {
        this.editingSaved.set(false);
        for (const locale of STORY_LOCALES) {
          const page = saved.pages.find((page) => page.locale === locale)!;
          this.form.controls[locale].reset({
            title: '',
            closing: '',
            hero: { alt: '' },
            published: page.published,
          });
        }
        this.sections.clear();
        const en = saved.pages.find((page) => page.locale === 'en')!;
        const ar = saved.pages.find((page) => page.locale === 'ar')!;
        this.form.controls.heroUrl.reset(en.content.hero.url || ar.content.hero.url || '');
        const keys = [
          ...new Set([...en.content.sections, ...ar.content.sections].map((s) => s.key)),
        ];
        for (const key of keys)
          this.sections.push(
            sectionGroup(
              key,
              en.content.sections.find((s) => s.key === key),
              ar.content.sections.find((s) => s.key === key),
              en.visibleSections.includes(key),
              ar.visibleSections.includes(key),
              true,
            ),
          );
        if (!keys.includes(this.expandedKey())) this.expandedKey.set(keys[0] ?? '');
        this.form.markAsPristine();
      });
    });
  }
  private savedPage(locale: 'en' | 'ar'): StoryAdminPage | undefined {
    return this.state.hasValue()
      ? this.state.value().pages.find((page) => page.locale === locale)
      : undefined;
  }
  protected sectionLabel(section: SectionGroup): string {
    return (
      section.controls.en.controls.label.value ||
      section.controls.ar.controls.label.value ||
      this.savedPage('en')?.content.sections.find(
        (saved) => saved.key === section.controls.key.value,
      )?.label ||
      this.savedPage('ar')?.content.sections.find(
        (saved) => saved.key === section.controls.key.value,
      )?.label ||
      ''
    );
  }
  protected loadSavedText(): void {
    if (!this.state.hasValue() || this.editingSaved() || this.saving() || this.uploads()) return;
    const fill = (control: FormControl<string>, value: string) => {
      if (!control.dirty) control.setValue(value);
    };
    for (const locale of STORY_LOCALES) {
      const page = this.savedPage(locale);
      if (!page) continue;
      const controls = this.form.controls[locale].controls;
      fill(controls.title, page.content.titleLines.join('\n'));
      fill(controls.closing, page.content.closingLines.join('\n'));
      fill(controls.hero.controls.alt, page.content.hero.alt);
      for (const section of this.sections.controls) {
        const saved = page.content.sections.find(
          (saved) => saved.key === section.controls.key.value,
        );
        if (!saved) continue;
        const copy = section.controls[locale].controls;
        fill(copy.label, saved.label);
        fill(copy.title, saved.titleLines.join('\n'));
        fill(copy.body, saved.body ?? '');
        fill(copy.note, saved.note ?? '');
        fill(copy.ctaLabel, saved.ctaLabel ?? '');
        fill(copy.ctaRoute, saved.ctaRoute ?? '');
        copy.images.controls.forEach((image, index) =>
          fill(image.controls.alt, saved.images[index]?.alt ?? ''),
        );
      }
    }
    this.editingSaved.set(true);
  }
  private savedText(control: FormControl<string>, saved = ''): string {
    return control.dirty || this.editingSaved() ? control.value : saved;
  }
  protected pageFields(locale: 'en' | 'ar'): readonly FormField[] {
    const group = this.form.controls[locale];
    let fields = this.cache.get(group);
    if (!fields) {
      fields = [
        this.text('title-' + locale, group.controls.title, 'TITLE', locale, true),
        this.text('closing-' + locale, group.controls.closing, 'CLOSING', locale, true),
      ];
      this.cache.set(group, fields);
    }
    return fields;
  }
  private text(
    id: string,
    control: ReturnType<typeof fb.control<string>>,
    key: string,
    locale: 'en' | 'ar',
    multiline = false,
  ): FormField {
    return {
      kind: multiline ? 'textarea' : 'input',
      id: 'story-' + id,
      control,
      labelKey: 'ADMIN.STORY_EDITOR.' + key,
      placeholderKey: 'ADMIN.STORY_EDITOR.' + key + '_PLACEHOLDER',
      direction: locale === 'ar' ? 'rtl' : 'ltr',
      rows: multiline ? 3 : undefined,
      errorKeys: { headingLines: 'ADMIN.STORY_EDITOR.LINES_ERROR' },
    };
  }
  protected copyFields(section: SectionGroup, locale: 'en' | 'ar'): readonly FormField[] {
    const group = section.controls[locale];
    let fields = this.cache.get(group);
    if (!fields) {
      const id = section.controls.key.value + '-' + locale;
      fields = [
        this.text(id + '-label', group.controls.label, 'LABEL', locale),
        this.text(id + '-title', group.controls.title, 'TITLE', locale, true),
        this.text(id + '-body', group.controls.body, 'BODY', locale, true),
        this.text(id + '-note', group.controls.note, 'NOTE', locale, true),
        this.text(id + '-cta', group.controls.ctaLabel, 'CTA', locale),
        this.text(id + '-route', group.controls.ctaRoute, 'ROUTE', 'en'),
      ];
      this.cache.set(group, fields);
    }
    const layout = section.controls.layout.value;
    const visible =
      layout === 'vision' ? [0, 2, 3] : layout === 'gallery' ? [0, 1] : [0, 1, 2, 4, 5];
    return fields.filter((_, index) => visible.includes(index));
  }
  protected layoutFields(section: SectionGroup): readonly FormField[] {
    let fields = this.cache.get(section);
    if (!fields) {
      fields = [
        {
          kind: 'select',
          id: 'story-layout-' + section.controls.key.value,
          labelKey: 'ADMIN.STORY_EDITOR.LAYOUT',
          control: section.controls.layout,
          options: ['vision', 'image-text', 'text-image', 'gallery'].map((value) => ({
            value,
            label: 'ADMIN.STORY_EDITOR.LAYOUT_' + value,
          })),
        },
      ];
      this.cache.set(section, fields);
    }
    return fields;
  }
  protected altFields(
    image: ReturnType<typeof imageGroup>,
    id: string,
    locale: 'en' | 'ar',
  ): readonly FormField[] {
    let fields = this.cache.get(image);
    if (!fields) {
      fields = [this.text(id, image.controls.alt, 'ALT', locale)];
      this.cache.set(image, fields);
    }
    return fields;
  }
  protected sectionToggled(event: Event, key: string): void {
    const target = event.target;
    if (!(target instanceof HTMLDetailsElement)) return;
    if (target.open) this.expandedKey.set(key);
    else if (this.expandedKey() === key) this.expandedKey.set('');
  }
  protected busy(value: boolean): void {
    this.uploads.update((count) => Math.max(0, count + (value ? 1 : -1)));
  }
  protected addImage(section: SectionGroup): void {
    const images = section.controls.images;
    const limit = section.controls.layout.value === 'gallery' ? 12 : 1;
    if (this.saving() || this.uploads() || images.length >= limit) return;
    images.push(fb.control(''));
    for (const locale of STORY_LOCALES) section.controls[locale].controls.images.push(imageGroup());
    this.form.markAsDirty();
  }
  protected add(): void {
    if (this.saving() || this.uploads() || this.sections.length >= 30) return;
    const key = 'section-' + crypto.randomUUID();
    this.sections.push(sectionGroup(key));
    this.expandedKey.set(key);
    this.activeView.set('sections');
    this.success.set('');
    this.form.markAsDirty();
  }
  protected move(index: number, delta: number): void {
    const next = index + delta;
    if (this.saving() || this.uploads() || next < 0 || next >= this.sections.length) return;
    const section = this.sections.at(index);
    this.sections.removeAt(index);
    this.sections.insert(next, section);
    this.success.set('');
    this.form.markAsDirty();
    this.document.getElementById('story-move-' + delta + '-' + section.controls.key.value)?.focus();
  }
  protected remove(section: SectionGroup): void {
    if (this.saving() || this.uploads()) return;
    const active = this.document.activeElement;
    this.removalTrigger = active instanceof HTMLElement ? active : null;
    this.pendingRemoval.set(section);
  }
  protected confirmRemoval(): void {
    const section = this.pendingRemoval();
    if (this.saving() || !section) return;
    const index = this.sections.controls.indexOf(section);
    if (index >= 0) {
      this.sections.removeAt(index);
      this.form.markAsDirty();
      this.success.set('');
    }
    this.pendingRemoval.set(null);
  }
  protected restoreFocus(): void {
    (this.removalTrigger?.isConnected
      ? this.removalTrigger
      : this.document.getElementById('story-add')
    )?.focus();
  }
  canLeave(): boolean | Promise<boolean> {
    if (this.saving() || this.uploads()) return false;
    return !this.form.dirty || this.dialogs.leave();
  }
  protected async save(draft: boolean): Promise<void> {
    if (this.saving() || this.uploads() || !this.state.hasValue()) return;
    this.error.set('');
    this.success.set('');
    if (
      !draft &&
      !STORY_LOCALES.some((locale) => this.form.controls[locale].controls.published.value)
    ) {
      this.activeView.set('page');
      this.error.set('SELECT_LANGUAGE');
      return;
    }
    this.form.updateValueAndValidity();
    const pages = STORY_LOCALES.map((locale) => {
      const page = this.form.controls[locale].getRawValue();
      const controls = this.form.controls[locale].controls;
      const saved = this.savedPage(locale)?.content;
      return {
        locale,
        title_lines: lines(this.savedText(controls.title, saved?.titleLines.join('\n'))),
        closing_lines: lines(this.savedText(controls.closing, saved?.closingLines.join('\n'))),
        hero_image_url: this.form.controls.heroUrl.value || null,
        hero_alt: this.savedText(controls.hero.controls.alt, saved?.hero.alt).trim(),
        is_published: !draft && page.published,
        story_sections: this.sections.controls.map((section, index) => {
          const value = section.controls[locale].getRawValue();
          const copy = section.controls[locale].controls;
          const previous = saved?.sections.find((s) => s.key === section.controls.key.value);
          return {
            section_key: section.controls.key.value,
            sort_order: index,
            layout: section.controls.layout.value,
            label: this.savedText(copy.label, previous?.label).trim(),
            title_lines: lines(this.savedText(copy.title, previous?.titleLines.join('\n'))),
            body: this.savedText(copy.body, previous?.body ?? '').trim() || null,
            note: this.savedText(copy.note, previous?.note ?? '').trim() || null,
            images: section.controls.images.controls.map((image, imageIndex) => ({
              url: image.value || null,
              alt: this.savedText(
                copy.images.at(imageIndex).controls.alt,
                previous?.images[imageIndex]?.alt,
              ).trim(),
            })),
            cta_label: this.savedText(copy.ctaLabel, previous?.ctaLabel ?? '').trim() || null,
            cta_route: this.savedText(copy.ctaRoute, previous?.ctaRoute ?? '').trim() || null,
            is_published: value.visible,
          };
        }),
      };
    });
    for (const page of pages) {
      const controls = this.form.controls[page.locale].controls;
      if (!page.title_lines.length || page.title_lines.length > 6)
        controls.title.setErrors({ headingLines: true });
      if (!page.closing_lines.length || page.closing_lines.length > 6)
        controls.closing.setErrors({ headingLines: true });
      page.story_sections.forEach((section, index) => {
        const copy = this.sections.at(index).controls[page.locale].controls;
        if (!section.label) copy.label.setErrors({ required: true });
        if (section.title_lines.length > 6) copy.title.setErrors({ headingLines: true });
      });
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      const pageLocale = STORY_LOCALES.find((locale) => this.form.controls[locale].invalid);
      const section = this.sections.controls.find((item) => item.invalid);
      if (pageLocale) {
        this.activeView.set('page');
        this.locale.set(pageLocale);
      } else if (section) {
        this.activeView.set('sections');
        this.expandedKey.set(section.controls.key.value);
        this.locale.set(section.controls.en.invalid ? 'en' : 'ar');
      }
      this.error.set('INVALID');
      return;
    }
    this.saving.set(true);
    this.form.disable();
    try {
      const result = await this.service.save(this.state.value().version, pages);
      this.state.set(result);
      this.form.markAsPristine();
      const key = draft ? 'DRAFT_SUCCESS' : 'PUBLISHED_SUCCESS';
      this.success.set(key);
      this.notifications.success('ADMIN.STORY_EDITOR.' + key);
    } catch (error) {
      this.error.set(
        error instanceof Error && error.message === 'CONFLICT' ? 'CONFLICT' : 'SAVE_ERROR',
      );
    } finally {
      this.form.enable();
      this.saving.set(false);
    }
  }
}

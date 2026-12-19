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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { ImageUpload } from '../../shared/components/image-upload/image-upload';
import { HomeEditorActions } from './home-editor-actions';
import {
  HOME_LAYOUTS,
  HOME_POSITIONS,
  HOME_SLOTS,
  HomeAdminService,
  HomeAnnotationAdmin,
  HomeChoice,
  HomeDocument,
  HomeItemAdmin,
  HomeLayout,
  HomeLocale,
  HomeMediaAdmin,
  HomeSectionAdmin,
  HomeText,
} from './home-admin.service';
import { AdminConfirm } from '../../shared/services/admin-confirm';

const fb = new FormBuilder().nonNullable;
const route = Validators.pattern(
  /^\/(shop|new-arrivals|kids|our-story|privacy|collections(?:\/[a-z0-9-]+)?|product\/[a-z0-9-]+)$/,
);
const splitLines = (value: string) =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
const heading: ValidatorFn = (control) =>
  typeof control.value === 'string' && splitLines(control.value).length <= 6
    ? null
    : { headingLines: true };
function copyGroup(
  value: Partial<
    Record<
      'eyebrow' | 'title' | 'body' | 'note' | 'primaryLabel' | 'secondaryLabel' | 'alt' | 'label',
      string
    >
  > = {},
) {
  return fb.group({
    eyebrow: [value.eyebrow ?? '', Validators.maxLength(160)],
    title: [value.title ?? '', [Validators.maxLength(3000), heading]],
    body: [value.body ?? '', Validators.maxLength(10000)],
    note: [value.note ?? '', Validators.maxLength(2000)],
    primaryLabel: [value.primaryLabel ?? '', Validators.maxLength(160)],
    secondaryLabel: [value.secondaryLabel ?? '', Validators.maxLength(160)],
    alt: [value.alt ?? '', Validators.maxLength(1000)],
    label: [value.label ?? '', Validators.maxLength(160)],
  });
}
type CopyGroup = ReturnType<typeof copyGroup>;
type CopyKey = keyof CopyGroup['controls'];
function annotationGroup(value?: HomeAnnotationAdmin) {
  return fb.group({
    id: value?.id ?? crypto.randomUUID(),
    position: value?.position ?? 'upper-right',
    visible: value?.is_published ?? true,
    en: copyGroup({ title: value?.title.en, body: value?.body.en }),
    ar: copyGroup({ title: value?.title.ar, body: value?.body.ar }),
  });
}
function mediaGroup(slot: string, value?: HomeMediaAdmin) {
  return fb.group({
    id: value?.id ?? crypto.randomUUID(),
    slot,
    url: [value?.url ?? '', Validators.pattern(/^https:\/\/[^\s]+$/)],
    visible: value?.is_published ?? true,
    en: copyGroup({ alt: value?.alt.en, title: value?.title.en, body: value?.body.en }),
    ar: copyGroup({ alt: value?.alt.ar, title: value?.title.ar, body: value?.body.ar }),
    annotations: new FormArray((value?.annotations ?? []).map(annotationGroup)),
  });
}
function itemGroup(value?: HomeItemAdmin) {
  return fb.group({
    id: value?.id ?? crypto.randomUUID(),
    visible: value?.is_published ?? true,
    en: copyGroup({ label: value?.label.en }),
    ar: copyGroup({ label: value?.label.ar }),
  });
}
function sectionGroup(key: HomeLayout, value?: HomeSectionAdmin) {
  const localized = (locale: HomeLocale) =>
    copyGroup({
      eyebrow: value?.eyebrow[locale],
      title: value?.title_lines[locale].join('\n'),
      body: value?.body[locale],
      note: value?.note[locale],
      primaryLabel: value?.primary_label[locale],
      secondaryLabel: value?.secondary_label[locale],
    });
  return fb.group({
    key,
    visible: value?.is_published ?? false,
    primaryRoute: [value?.primary_route ?? '', route],
    secondaryRoute: [value?.secondary_route ?? '', route],
    en: localized('en'),
    ar: localized('ar'),
    media: new FormArray((value?.media ?? []).map((media) => mediaGroup(media.slot, media))),
    items: new FormArray((value?.items ?? []).map(itemGroup)),
  });
}
function selectionGroup(value: HomeChoice) {
  return fb.group({ id: value.id, name: fb.control(value.name), visible: value.is_published });
}
type SectionGroup = ReturnType<typeof sectionGroup>;
type MediaGroup = ReturnType<typeof mediaGroup>;
type SelectionGroup = ReturnType<typeof selectionGroup>;

@Component({
  selector: 'app-home-editor',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    FormFields,
    ImageUpload,
    HomeEditorActions,
  ],
  providers: [HomeAdminService],
  templateUrl: './home-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class HomeEditor {
  private readonly service = inject(HomeAdminService);
  private readonly document = inject(DOCUMENT);
  private readonly dialogs = inject(AdminConfirm);
  private readonly translate = inject(TranslateService);
  protected readonly locale = signal<HomeLocale>('en');
  protected readonly activeView = signal<'sections' | 'featured'>('sections');
  protected readonly addingSection = signal(false);
  protected readonly locales: readonly HomeLocale[] = ['en', 'ar'];
  protected readonly saving = signal(false);
  protected readonly uploads = signal(0);
  protected readonly error = signal('');
  protected readonly invalidSection = signal('');
  protected readonly success = signal(false);
  protected readonly editingSaved = signal(false);
  private readonly savedText = new WeakMap<FormControl<string>, string>();
  protected readonly sectionKeys = HOME_LAYOUTS;
  protected readonly selectedLayout = fb.control<string>('hero');
  protected readonly sections = new FormArray<SectionGroup>([]);
  protected readonly products = new FormArray<SelectionGroup>([]);
  protected readonly collections = new FormArray<SelectionGroup>([]);
  protected readonly form = fb.group({
    sections: this.sections,
    products: this.products,
    collections: this.collections,
  });
  protected readonly state = resource({
    loader: ({ abortSignal }) => this.service.load(abortSignal),
  });
  protected readonly choiceKind = signal<'products' | 'collections'>('products');
  protected readonly choiceSearch = fb.control('');
  private readonly search = toSignal(
    this.choiceSearch.valueChanges.pipe(debounceTime(250), distinctUntilChanged()),
    { initialValue: '' },
  );
  protected readonly choices = resource({
    params: () =>
      this.state.hasValue() ? { kind: this.choiceKind(), search: this.search() } : undefined,
    loader: ({ params, abortSignal }) =>
      this.service.choices(params.kind, params.search, abortSignal),
  });
  /** Thumbnail URLs by product/collection id; a missing entry shows a placeholder. */
  protected readonly thumbnails = signal<ReadonlyMap<string, string>>(new Map());
  private readonly requestedThumbnails = new Set<string>();
  private version = '';
  private readonly fieldsCache = new WeakMap<CopyGroup, Map<string, readonly FormField[]>>();
  constructor() {
    effect(() => {
      if (this.state.hasValue()) {
        const value = this.state.value();
        untracked(() => this.populate(value));
      }
    });
    effect(() => {
      if (!this.choices.hasValue()) return;
      const kind = this.choiceKind();
      const ids = this.choices.value().map((choice) => choice.id);
      untracked(() => void this.loadThumbnails(kind, ids));
    });
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.success.set(false);
    });
  }
  private populate(value: HomeDocument): void {
    this.editingSaved.set(false);
    this.version = value.version;
    this.sections.clear();
    this.products.clear();
    this.collections.clear();
    for (const section of value.sections)
      this.sections.push(sectionGroup(section.section_key, section));
    for (const product of value.products) this.products.push(selectionGroup(product));
    for (const collection of value.collections) this.collections.push(selectionGroup(collection));
    void this.loadThumbnails(
      'products',
      value.products.map((product) => product.id),
    );
    void this.loadThumbnails(
      'collections',
      value.collections.map((collection) => collection.id),
    );
    for (const section of this.sections.controls) {
      for (const control of this.textControls(section)) {
        this.savedText.set(control, control.value);
        control.setValue('', { emitEvent: false });
      }
    }
    this.selectedLayout.setValue(HOME_LAYOUTS.find((key) => !this.hasLayout(key)) ?? '');
    this.form.markAsPristine();
  }
  private textControls(section: SectionGroup): readonly FormControl<string>[] {
    const copies = [section.controls.en, section.controls.ar];
    for (const media of section.controls.media.controls) {
      copies.push(media.controls.en, media.controls.ar);
      for (const annotation of media.controls.annotations.controls)
        copies.push(annotation.controls.en, annotation.controls.ar);
    }
    for (const item of section.controls.items.controls)
      copies.push(item.controls.en, item.controls.ar);
    return [
      ...copies.flatMap((copy) => Object.values(copy.controls)),
      section.controls.primaryRoute,
      section.controls.secondaryRoute,
    ];
  }
  protected loadSavedText(): void {
    if (this.editingSaved() || this.saving() || this.uploads()) return;
    for (const section of this.sections.controls)
      for (const control of this.textControls(section)) {
        if (!control.dirty && this.savedText.has(control))
          control.setValue(this.savedText.get(control) ?? '');
      }
    this.editingSaved.set(true);
  }
  protected placeholder(control: FormControl<string>): string {
    return this.savedText.get(control) ?? '';
  }
  private text(control: FormControl<string>): string {
    return control.dirty || this.editingSaved()
      ? control.value
      : (this.savedText.get(control) ?? control.value);
  }
  protected loadError(): string {
    const error = this.state.error();
    return (
      'ADMIN.HOME_EDITOR.' +
      (error instanceof Error && error.message === 'SETUP_REQUIRED'
        ? 'SETUP_REQUIRED'
        : 'LOAD_ERROR')
    );
  }
  protected fields(group: CopyGroup, keys: readonly CopyKey[], id: string): readonly FormField[] {
    let cache = this.fieldsCache.get(group);
    if (!cache) {
      cache = new Map();
      this.fieldsCache.set(group, cache);
    }
    const cacheKey = keys.join(',');
    const existing = cache.get(cacheKey);
    if (existing) return existing;
    const fields: readonly FormField[] = keys.map((key) => ({
      kind: 'textarea',
      id: id + '-' + key,
      labelKey: 'ADMIN.HOME_EDITOR.FIELD.' + key,
      placeholderKey: this.placeholder(group.controls[key]) || 'ADMIN.HOME_EDITOR.FIELD.' + key,
      control: group.controls[key],
      rows: key === 'body' ? 4 : key === 'title' ? 3 : 2,
      fullWidth: key === 'body' || key === 'title',
      direction: this.locale() === 'ar' ? 'rtl' : 'ltr',
    }));
    cache.set(cacheKey, fields);
    return fields;
  }
  protected sectionFields(section: SectionGroup): readonly CopyKey[] {
    const key = section.controls.key.value;
    const fields: CopyKey[] = ['eyebrow', 'title'];
    if (key !== 'collections') fields.push('body');
    if (['hero', 'anatomy', 'newsletter'].includes(key)) fields.push('note');
    if (['hero', 'intro', 'collections', 'anatomy', 'sport', 'kids'].includes(key))
      fields.push('primaryLabel');
    if (key === 'hero') fields.push('secondaryLabel');
    return fields;
  }
  protected hasPrimary(section: SectionGroup): boolean {
    return this.sectionFields(section).includes('primaryLabel');
  }
  protected missingSlots(section: SectionGroup): readonly string[] {
    return HOME_SLOTS[section.controls.key.value].filter(
      (slot) =>
        !section.controls.media.controls.some((media) => media.controls.slot.value === slot),
    );
  }
  protected hasLayout(key: HomeLayout): boolean {
    return this.sections.controls.some((section) => section.controls.key.value === key);
  }
  protected canAddSection(): boolean {
    return HOME_LAYOUTS.some((key) => key === this.selectedLayout.value && !this.hasLayout(key));
  }
  protected addSection(): void {
    const key = HOME_LAYOUTS.find((key) => key === this.selectedLayout.value);
    if (!key || this.hasLayout(key) || this.saving()) return;
    this.sections.push(sectionGroup(key));
    this.addingSection.set(false);
    this.selectedLayout.setValue(HOME_LAYOUTS.find((key) => !this.hasLayout(key)) ?? '');
    this.form.markAsDirty();
  }
  protected addMedia(section: SectionGroup, slot: string): void {
    if (!this.missingSlots(section).includes(slot)) return;
    section.controls.media.push(mediaGroup(slot));
    this.form.markAsDirty();
  }
  protected addAnnotation(media: MediaGroup): void {
    const position = HOME_POSITIONS.find(
      (position) =>
        !media.controls.annotations.controls.some(
          (annotation) => annotation.controls.position.value === position,
        ),
    );
    if (!position) return;
    const group = annotationGroup();
    group.controls.position.setValue(position);
    media.controls.annotations.push(group);
    this.form.markAsDirty();
  }
  protected readonly positions = HOME_POSITIONS;
  protected addItem(section: SectionGroup): void {
    if (section.controls.items.length >= 20) return;
    section.controls.items.push(itemGroup());
    this.form.markAsDirty();
  }
  protected move<
    T extends
      | SectionGroup
      | MediaGroup
      | SelectionGroup
      | ReturnType<typeof itemGroup>
      | ReturnType<typeof annotationGroup>,
  >(array: FormArray<T>, index: number, direction: number, control: T): void {
    const target = index + direction;
    if (target < 0 || target >= array.length) return;
    array.removeAt(index);
    array.insert(target, control);
    this.form.markAsDirty();
  }
  protected async remove<
    T extends
      | SectionGroup
      | MediaGroup
      | SelectionGroup
      | ReturnType<typeof itemGroup>
      | ReturnType<typeof annotationGroup>,
  >(array: FormArray<T>, index: number): Promise<void> {
    if (!(await this.dialogs.delete('ADMIN.HOME_EDITOR.CONFIRM_REMOVE'))) return;
    if (Object.is(array, this.sections)) {
      const section = this.sections.at(index);
      if (section.controls.key.value === 'signature') this.products.clear();
      if (section.controls.key.value === 'collections') this.collections.clear();
      this.selectedLayout.setValue(section.controls.key.value);
    }
    array.removeAt(index);
    this.form.markAsDirty();
  }
  private async loadThumbnails(
    kind: 'products' | 'collections',
    ids: readonly string[],
  ): Promise<void> {
    const missing = ids.filter((id) => !this.requestedThumbnails.has(id));
    if (!missing.length) return;
    for (const id of missing) this.requestedThumbnails.add(id);
    try {
      const found = await this.service.thumbnails(kind, missing);
      if (found.size) this.thumbnails.update((current) => new Map([...current, ...found]));
    } catch {
      // Thumbnails are a convenience; allow a later retry and keep the placeholder.
      for (const id of missing) this.requestedThumbnails.delete(id);
    }
  }
  protected name(value: HomeText): string {
    return value[this.locale()] || value.en || value.ar;
  }
  protected selected(choice: HomeChoice): boolean {
    return this.selection().controls.some((group) => group.controls.id.value === choice.id);
  }
  protected selection(): FormArray<SelectionGroup> {
    return this.choiceKind() === 'products' ? this.products : this.collections;
  }
  protected addChoice(choice: HomeChoice): void {
    if (
      !this.hasLayout(this.choiceKind() === 'products' ? 'signature' : 'collections') ||
      this.selected(choice) ||
      this.selection().length >= (this.choiceKind() === 'products' ? 12 : 24)
    )
      return;
    this.selection().push(selectionGroup(choice));
    this.form.markAsDirty();
  }
  protected limitReached(): boolean {
    return (
      !this.hasLayout(this.choiceKind() === 'products' ? 'signature' : 'collections') ||
      this.selection().length >= (this.choiceKind() === 'products' ? 12 : 24)
    );
  }
  protected uploading(busy: boolean): void {
    this.uploads.update((count) => Math.max(0, count + (busy ? 1 : -1)));
  }
  canLeave(): boolean | Promise<boolean> {
    if (this.saving() || this.uploads()) return false;
    return !this.form.dirty || this.dialogs.leave();
  }
  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.form.dirty || this.saving() || this.uploads()) event.preventDefault();
  }
  protected async save(draft: boolean): Promise<void> {
    if (this.saving() || this.uploads() || !this.state.hasValue()) return;
    this.error.set('');
    this.success.set(false);
    this.invalidSection.set('');
    for (const section of this.sections.controls) {
      for (const locale of this.locales) {
        const title = section.controls[locale].controls.title;
        title.updateValueAndValidity();
        if (section.controls.visible.value && splitLines(this.text(title)).length === 0)
          title.setErrors({ required: true });
        if (section.controls[locale].invalid && !this.invalidSection()) {
          this.locale.set(locale);
          this.invalidSection.set(section.controls.key.value);
        }
      }
    }
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.error.set('INVALID');
      return;
    }
    const localized = (group: { en: CopyGroup; ar: CopyGroup }, key: CopyKey) => ({
      en: this.text(group.en.controls[key]),
      ar: this.text(group.ar.controls[key]),
    });
    const selections = (array: FormArray<SelectionGroup>) =>
      array.controls.map((group) => ({
        id: group.controls.id.value,
        is_published: group.controls.visible.value,
      }));
    const payload = {
      is_published: !draft,
      products: selections(this.products),
      collections: selections(this.collections),
      sections: this.sections.controls.map((section) => ({
        section_key: section.controls.key.value,
        is_published: section.controls.visible.value,
        eyebrow: localized(section.controls, 'eyebrow'),
        title_lines: {
          en: splitLines(this.text(section.controls.en.controls.title)),
          ar: splitLines(this.text(section.controls.ar.controls.title)),
        },
        body: localized(section.controls, 'body'),
        note: localized(section.controls, 'note'),
        primary_label: localized(section.controls, 'primaryLabel'),
        secondary_label: localized(section.controls, 'secondaryLabel'),
        primary_route: this.text(section.controls.primaryRoute) || null,
        secondary_route: this.text(section.controls.secondaryRoute) || null,
        media: section.controls.media.controls.map((media) => ({
          id: media.controls.id.value,
          slot: media.controls.slot.value,
          url: media.controls.url.value || null,
          is_published: media.controls.visible.value,
          alt: localized(media.controls, 'alt'),
          title: localized(media.controls, 'title'),
          body: localized(media.controls, 'body'),
          annotations: media.controls.annotations.controls.map((annotation) => ({
            id: annotation.controls.id.value,
            position: annotation.controls.position.value,
            is_published: annotation.controls.visible.value,
            title: localized(annotation.controls, 'title'),
            body: localized(annotation.controls, 'body'),
          })),
        })),
        items: section.controls.items.controls.map((item) => ({
          id: item.controls.id.value,
          is_published: item.controls.visible.value,
          label: localized(item.controls, 'label'),
        })),
      })),
    };
    this.saving.set(true);
    try {
      this.populate(await this.service.save(this.version, payload));
      this.success.set(true);
    } catch (error) {
      this.error.set(
        error instanceof Error && error.message === 'CONFLICT' ? 'CONFLICT' : 'SAVE_ERROR',
      );
    } finally {
      this.saving.set(false);
    }
  }
}

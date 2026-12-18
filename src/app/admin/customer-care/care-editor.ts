import { FormFields } from '../../shared/components/form-fields/form-fields';
import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  Injector,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { NotificationService } from '../../shared/services/notification.service';
import { FormField } from '../../shared/components/form-fields/form-field';
import { CARE_PAGES, CareContent, CareEntry, CareText } from '../../shared/models/customer-care';
import { CustomerCareService } from '../../shared/services/customer-care.service';
import { AdminConfirm } from '../shared/services/admin-confirm';

const LANGUAGES = ['en', 'ar'] as const;
const PREFIX = 'ADMIN.CARE.';
function copyGroup(value?: CareText, limit = 300) {
  const fb = new FormBuilder().nonNullable;
  return fb.group({
    en: [value?.en ?? '', Validators.maxLength(limit)],
    ar: [value?.ar ?? '', Validators.maxLength(limit)],
  });
}
function entryGroup(value?: CareEntry) {
  const fb = new FormBuilder().nonNullable;
  return fb.group({
    id: value?.id ?? crypto.randomUUID(),
    group: copyGroup(value?.group),
    title: copyGroup(value?.title),
    body: copyGroup(value?.body, 10000),
  });
}
@Component({
  selector: 'app-care-editor',
  imports: [FormFields, ReactiveFormsModule, RouterLink, TranslatePipe, DialogModule],
  templateUrl: './care-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CareEditor {
  private readonly injector = inject(Injector);
  protected readonly locale = signal<'en' | 'ar'>('en');
  protected readonly activeView = signal<'page' | 'entries'>('page');
  protected readonly expandedId = signal<string | null>(null);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly config = computed(() =>
    CARE_PAGES.find((page) => page.key === this.params().get('page')),
  );
  private readonly service = inject(CustomerCareService);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly document = inject(DOCUMENT);
  private readonly dialogs = inject(AdminConfirm);
  private readonly translate = inject(TranslateService);
  private readonly notifications = inject(NotificationService);
  protected readonly pendingRemoval = signal<ReturnType<typeof entryGroup> | null>(null);
  private removalTrigger: HTMLElement | null = null;
  protected readonly state = resource({
    params: () => this.config()?.key,
    loader: ({ params, abortSignal }) => this.service.load(params, abortSignal, true),
  });
  protected readonly entries = new FormArray<ReturnType<typeof entryGroup>>([]);
  protected readonly form = this.fb.group({
    eyebrow: copyGroup(undefined, 3000),
    intro: copyGroup(undefined, 3000),
    entries: this.entries,
  });
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly success = signal('');
  protected readonly headerFields: readonly FormField[] = [
    ...this.fields('eyebrow', this.form.controls.eyebrow, 'EYEBROW', false, 3000),
    ...this.fields('intro', this.form.controls.intro, 'INTRO', true, 3000),
  ];
  private readonly fieldCache = new WeakMap<ReturnType<typeof entryGroup>, readonly FormField[]>();
  constructor() {
    effect(() => {
      if (!this.state.hasValue()) return;
      const document = this.state.value();
      untracked(() => {
        this.pendingRemoval.set(null);
        this.expandedId.set(null);
        this.entries.clear();
        this.form.reset({ eyebrow: document?.content.eyebrow, intro: document?.content.intro });
        for (const entry of document?.content.entries ?? []) this.entries.push(entryGroup(entry));
        this.form.markAsPristine();
        this.error.set('');
      });
    });
  }
  private fields(
    id: string,
    group: ReturnType<typeof copyGroup>,
    label: string,
    multiline = false,
    maxLength = 300,
  ): readonly FormField[] {
    return LANGUAGES.map((locale) => ({
      kind: multiline ? 'textarea' : 'input',
      id: 'care-' + id + '-' + locale,
      labelKey: PREFIX + label + '_' + locale.toUpperCase(),
      placeholderKey: PREFIX + label + '_PLACEHOLDER',
      direction: locale === 'ar' ? 'rtl' : 'ltr',
      control: group.controls[locale],
      maxLength,
      rows: multiline ? 4 : undefined,
      optional: true,
    }));
  }
  protected entryFields(entry: ReturnType<typeof entryGroup>): readonly FormField[] {
    let fields = this.fieldCache.get(entry);
    if (!fields) {
      const id = entry.controls.id.value;
      fields = [
        ...(this.config()?.key === 'faq'
          ? this.fields(id + '-group', entry.controls.group, 'GROUP')
          : []),
        ...this.fields(
          id + '-title',
          entry.controls.title,
          this.config()?.key === 'faq' ? 'QUESTION' : 'HEADING',
        ),
        ...this.fields(
          id + '-body',
          entry.controls.body,
          this.config()?.key === 'faq' ? 'ANSWER' : 'BODY',
          true,
          10000,
        ),
      ];
      this.fieldCache.set(entry, fields);
    }
    return fields;
  }
  protected localized(fields: readonly FormField[]): readonly FormField[] {
    return fields.filter((field) => field.direction === (this.locale() === 'ar' ? 'rtl' : 'ltr'));
  }
  protected entryLabel(entry: ReturnType<typeof entryGroup>): string {
    return (
      entry.controls.title.controls[this.locale()].value ||
      entry.controls.title.controls.en.value ||
      entry.controls.title.controls.ar.value
    );
  }
  protected toggleEntry(event: Event, id: string): void {
    if (!(event.target instanceof HTMLDetailsElement)) return;
    if (event.target.open) this.expandedId.set(id);
    else if (this.expandedId() === id) this.expandedId.set(null);
  }
  protected add(): void {
    if (this.saving() || this.entries.length >= 100) return;
    const entry = entryGroup();
    this.entries.push(entry);
    this.activeView.set('entries');
    this.expandedId.set(entry.controls.id.value);
    afterNextRender(
      () => {
        this.document
          .getElementById('care-' + entry.controls.id.value + '-title-' + this.locale())
          ?.focus();
      },
      { injector: this.injector },
    );
    this.form.markAsDirty();
  }
  protected remove(index: number): void {
    if (this.saving()) return;
    const active = this.document.activeElement;
    this.removalTrigger = active instanceof HTMLElement ? active : null;
    this.pendingRemoval.set(this.entries.at(index));
  }
  protected confirmRemoval(): void {
    const entry = this.pendingRemoval();
    if (this.saving() || !entry) return;
    const index = this.entries.controls.indexOf(entry);
    if (index < 0) {
      this.pendingRemoval.set(null);
      return;
    }
    this.entries.removeAt(index);
    this.form.markAsDirty();
    this.success.set('');
    this.pendingRemoval.set(null);
  }
  protected restoreRemovalFocus(): void {
    const target = this.removalTrigger?.isConnected
      ? this.removalTrigger
      : this.document.getElementById('care-add-entry');
    target?.focus({ preventScroll: true });
    this.removalTrigger = null;
  }
  protected move(index: number, delta: number): void {
    const next = index + delta;
    if (this.saving() || next < 0 || next >= this.entries.length) return;
    const entry = this.entries.at(index);
    this.entries.removeAt(index);
    this.entries.insert(next, entry);
    this.form.markAsDirty();
    this.document.getElementById('care-move-' + delta + '-' + entry.controls.id.value)?.focus();
  }
  canLeave(): boolean | Promise<boolean> {
    if (this.saving()) return false;
    return !this.form.dirty || this.dialogs.leave();
  }
  protected async save(published: boolean): Promise<void> {
    const config = this.config();
    if (this.saving() || !config || !this.state.hasValue() || !this.state.value()) return;
    this.error.set('');
    this.success.set('');
    for (const entry of this.entries.controls) {
      let hasContent = false;
      for (const locale of LANGUAGES) {
        const title = entry.controls.title.controls[locale];
        const body = entry.controls.body.controls[locale];
        if (title.value.trim() || body.value.trim()) hasContent = true;
        if (!!title.value.trim() !== !!body.value.trim()) {
          (!title.value.trim() ? title : body).setErrors({ required: true });
        }
      }
      if (!hasContent) entry.controls.title.controls.en.setErrors({ required: true });
    }
    if (this.form.invalid || (published && !this.entries.length)) {
      this.form.markAllAsTouched();
      const entry = this.entries.controls.find((item) => item.invalid);
      if (entry || (published && !this.entries.length)) {
        this.activeView.set('entries');
        this.expandedId.set(entry?.controls.id.value ?? null);
        if (entry)
          this.locale.set(
            LANGUAGES.find((locale) =>
              [entry.controls.group, entry.controls.title, entry.controls.body].some(
                (group) => group.controls[locale].invalid,
              ),
            ) ?? 'en',
          );
      } else {
        this.activeView.set('page');
        this.locale.set(
          LANGUAGES.find(
            (locale) =>
              this.form.controls.eyebrow.controls[locale].invalid ||
              this.form.controls.intro.controls[locale].invalid,
          ) ?? 'en',
        );
      }
      this.error.set('INVALID');
      return;
    }
    const value = this.form.getRawValue();
    const trim = (text: CareText): CareText => ({ en: text.en.trim(), ar: text.ar.trim() });
    const content: CareContent = {
      eyebrow: trim(value.eyebrow),
      intro: trim(value.intro),
      entries: value.entries.map((entry) => ({
        ...entry,
        group: trim(entry.group),
        title: trim(entry.title),
        body: trim(entry.body),
      })),
    };
    this.saving.set(true);
    this.form.disable();
    try {
      const saved = await this.service.save(
        config.key,
        this.state.value()!.version,
        content,
        published,
      );
      this.state.set(saved);
      this.form.markAsPristine();
      this.success.set(published ? 'PUBLISHED_SUCCESS' : 'DRAFT_SUCCESS');
      this.notifications.success(PREFIX + (published ? 'PUBLISHED_SUCCESS' : 'DRAFT_SUCCESS'));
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

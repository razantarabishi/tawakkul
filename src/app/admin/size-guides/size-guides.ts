import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  effect,
  inject,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MultiSelectModule } from 'primeng/multiselect';
import { SizeGuide, GuideText } from '../../shared/models/size-guide';
import { SizeGuideService } from '../../shared/services/size-guide.service';
import { LanguageService } from '../../shared/services/language.service';
import { AdminMedia } from '../shared/services/admin-media';
import { NotificationService } from '../../shared/services/notification.service';
import { AdminConfirm } from '../shared/services/admin-confirm';

const fb = new FormBuilder().nonNullable;
function starter(id: string, title: GuideText, kids = false): SizeGuide {
  const names = kids
    ? [
        { en: 'Height', ar: 'الطول' },
        { en: 'Chest', ar: 'الصدر' },
        { en: 'Length', ar: 'طول القطعة' },
      ]
    : [
        { en: 'Bust', ar: 'الصدر' },
        { en: 'Waist', ar: 'الخصر' },
        { en: 'Hips', ar: 'الورك' },
      ];
  return {
    id,
    version: '',
    published: false,
    categories: [],
    products: [],
    content: {
      title,
      instructions: { en: '', ar: '' },
      unit: 'cm',
      basis: 'garment',
      image: '',
      columns: names.map((title, i) => ({ id: 'measurement-' + i, title })),
      rows: (kids ? ['4–6Y', '7–9Y', '10–12Y'] : ['S–M', 'L–XL']).map((label, i) => ({
        id: 'size-' + i,
        label,
        values: [null, null, null],
      })),
    },
  };
}
function copy(value?: GuideText, max = 200) {
  return fb.group({
    en: [value?.en ?? '', Validators.maxLength(max)],
    ar: [value?.ar ?? '', Validators.maxLength(max)],
  });
}
function column(value?: { id: string; title: GuideText }) {
  return fb.group({ id: value?.id ?? crypto.randomUUID(), title: copy(value?.title) });
}
function row(count: number, value?: { id: string; label: string; values: (number | null)[] }) {
  return fb.group({
    id: value?.id ?? crypto.randomUUID(),
    label: [value?.label ?? '', [Validators.required, Validators.maxLength(50)]],
    values: new FormArray(
      Array.from({ length: count }, (_, i) =>
        new FormBuilder().control<number | null>(value?.values[i] ?? null, [
          Validators.min(0.001),
          Validators.max(10000),
        ]),
      ),
    ),
  });
}
@Component({
  selector: 'app-size-guides',
  imports: [ReactiveFormsModule, TranslatePipe, MultiSelectModule],
  templateUrl: './size-guides.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SizeGuides {
  private readonly service = inject(SizeGuideService);
  private readonly notifications = inject(NotificationService);
  private readonly media = inject(AdminMedia);
  private readonly document = inject(DOCUMENT);
  private readonly dialogs = inject(AdminConfirm);
  private readonly translate = inject(TranslateService);
  private readonly language = inject(LanguageService);
  protected readonly state = resource({
    loader: ({ abortSignal }) => this.service.admin(abortSignal),
  });
  private readonly drafts = signal<SizeGuide[]>([
    starter('d1cb4d9b-a11a-47cb-bcb0-000000000001', {
      en: 'New size guide',
      ar: 'دليل مقاسات جديد',
    }),
    starter('d1cb4d9b-a11a-47cb-bcb0-000000000002', {
      en: 'Women’s Standard Sizes',
      ar: 'المقاسات النسائية القياسية',
    }),
    starter(
      'd1cb4d9b-a11a-47cb-bcb0-000000000003',
      { en: 'Tawakkul Kids Sizes', ar: 'مقاسات توكّل للأطفال' },
      true,
    ),
  ]);
  protected readonly guides = computed(() => {
    const saved = this.state.hasValue() ? this.state.value().guides : [];
    return [
      ...this.drafts().map((d) => saved.find((g) => g.id === d.id) ?? d),
      ...saved.filter((g) => !this.drafts().some((d) => d.id === g.id)),
    ];
  });
  protected readonly selected = signal<SizeGuide | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly success = signal(false);
  protected readonly languages = ['en', 'ar'] as const;
  protected readonly measurementLanguage = signal(this.language.language());
  protected readonly columns = new FormArray<ReturnType<typeof column>>([]);
  protected readonly rows = new FormArray<ReturnType<typeof row>>([]);
  protected readonly form = fb.group({
    title: copy(),
    instructions: copy(undefined, 10000),
    unit: fb.control<'cm' | 'in'>('cm'),
    basis: fb.control<'body' | 'garment'>('garment'),
    image: '',
    published: false,
    categories: fb.control<string[]>([]),
    products: fb.control<string[]>([]),
    columns: this.columns,
    rows: this.rows,
  });
  constructor() {
    this.load(this.drafts()[0]);
    effect(() => {
      const saved = this.state.hasValue() ? this.state.value().guides : [];
      untracked(() => {
        const current = this.selected();
        const match = saved.find((g) => g.id === current?.id);
        if (match && !this.form.dirty && !this.busy()) this.load(match);
      });
    });
  }
  protected label(value: GuideText): string {
    return value[this.language.language()] || value.en || value.ar;
  }
  canLeave(): boolean | Promise<boolean> {
    if (this.busy()) return false;
    return !this.form.dirty || this.dialogs.leave();
  }
  @HostListener('window:beforeunload', ['$event'])
  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.form.dirty || this.busy()) event.preventDefault();
  }
  protected async choose(guide: SizeGuide | null): Promise<void> {
    if (!(await this.canLeave())) return;
    if (guide) this.load(guide);
    else {
      const draft = starter(crypto.randomUUID(), { en: 'New size guide', ar: 'دليل مقاسات جديد' });
      this.drafts.update((drafts) => [...drafts, draft]);
      this.load(draft);
    }
  }
  private load(guide: SizeGuide | null): void {
    this.selected.set(guide);
    this.columns.clear();
    this.rows.clear();
    this.form.reset({
      title: guide?.content.title ?? { en: '', ar: '' },
      instructions: guide?.content.instructions ?? { en: '', ar: '' },
      unit: guide?.content.unit ?? 'cm',
      basis: guide?.content.basis ?? 'garment',
      image: guide?.content.image ?? '',
      published: guide?.published ?? false,
      categories: guide?.categories ?? [],
      products: guide?.products ?? [],
    });
    for (const c of guide?.content.columns ?? []) this.columns.push(column(c));
    for (const r of guide?.content.rows ?? []) this.rows.push(row(this.columns.length, r));
    this.form.markAsPristine();
    this.error.set('');
    this.success.set(false);
  }
  protected async discard(): Promise<void> {
    if (await this.canLeave()) this.load(this.selected());
  }
  protected addColumn(): void {
    if (this.columns.length >= 12) return;
    this.columns.push(column());
    for (const r of this.rows.controls)
      r.controls.values.push(
        new FormBuilder().control<number | null>(null, [
          Validators.min(0.001),
          Validators.max(10000),
        ]),
      );
    this.form.markAsDirty();
  }
  protected async removeColumn(index: number): Promise<void> {
    if (!(await this.dialogs.delete())) return;
    this.columns.removeAt(index);
    for (const r of this.rows.controls) r.controls.values.removeAt(index);
    this.form.markAsDirty();
  }
  protected addRow(): void {
    if (this.rows.length < 100) {
      this.rows.push(row(this.columns.length));
      this.form.markAsDirty();
    }
  }
  protected async removeRow(index: number): Promise<void> {
    if (!(await this.dialogs.delete())) return;
    this.rows.removeAt(index);
    this.form.markAsDirty();
  }
  protected async upload(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.[0] || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      this.form.controls.image.setValue(await this.media.upload(input.files[0]));
      this.form.markAsDirty();
    } catch {
      this.error.set('UPLOAD_ERROR');
    } finally {
      this.busy.set(false);
      input.value = '';
    }
  }
  protected async save(): Promise<void> {
    if (this.busy()) return;
    const value = this.form.getRawValue();
    const named = (v: GuideText) => !!(v.en.trim() || v.ar.trim());
    if (
      this.form.invalid ||
      !named(value.title) ||
      value.columns.some((c) => !named(c.title)) ||
      new Set(value.rows.map((r) => r.label.trim().toLowerCase())).size !== value.rows.length ||
      (value.published &&
        (!value.rows.length ||
          !value.columns.length ||
          value.rows.some((r) => r.values.some((v) => v === null))))
    ) {
      this.form.markAllAsTouched();
      this.error.set('INVALID');
      return;
    }
    const previous = this.selected();
    const guide: SizeGuide = {
      id: previous?.id ?? crypto.randomUUID(),
      version: previous?.version ?? '',
      published: value.published,
      categories: value.categories,
      products: value.products,
      content: {
        title: value.title,
        instructions: value.instructions,
        unit: value.unit,
        basis: value.basis,
        image: value.image,
        columns: value.columns,
        rows: value.rows,
      },
    };
    this.busy.set(true);
    this.error.set('');
    this.success.set(false);
    this.form.disable();
    try {
      const saved = await this.service.save(guide, previous?.version || null);
      this.state.update((state) =>
        state
          ? { ...state, guides: [...state.guides.filter((g) => g.id !== saved.id), saved] }
          : state,
      );
      this.load(saved);
      this.success.set(true);
      this.notifications.success('SIZE_GUIDES.ALL_SAVED');
    } catch (error) {
      this.error.set(
        error instanceof Error && ['CONFLICT', 'ASSIGNED'].includes(error.message)
          ? error.message
          : 'REQUEST_ERROR',
      );
    } finally {
      this.form.enable();
      this.busy.set(false);
    }
  }
  protected async remove(): Promise<void> {
    const guide = this.selected();
    if (
      !guide ||
      this.busy() ||
      !(await this.dialogs.delete('SIZE_GUIDES.DELETE_CONFIRM'))
    )
      return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (guide.version) await this.service.remove(guide);
      this.drafts.update((drafts) => drafts.filter((d) => d.id !== guide.id));
      this.state.update((state) =>
        state ? { ...state, guides: state.guides.filter((g) => g.id !== guide.id) } : state,
      );
      this.load(this.guides()[0] ?? null);
    } catch (error) {
      this.error.set(
        error instanceof Error && error.message === 'CONFLICT' ? 'CONFLICT' : 'REQUEST_ERROR',
      );
    } finally {
      this.busy.set(false);
    }
  }
}

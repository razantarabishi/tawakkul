import { BilingualFields } from '../../shared/components/bilingual-fields/bilingual-fields';
import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  resource,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Dialog } from 'primeng/dialog';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { ImagePlaceholder } from '../../../shared/components/image-placeholder/image-placeholder';
import { ImageCard } from '../../shared/components/image-card/image-card';
import { Pagination, PaginationChange } from '../../../shared/components/pagination/pagination';
import { LanguageService } from '../../../shared/services/language.service';
import { DisplayCurrency } from '../../../shared/services/display-currency.service';
import { NotificationService } from '../../../shared/services/notification.service';
import { AdminMedia, AdminMediaError } from '../../shared/services/admin-media';
import { ProductsService } from '../../products/products.service';
import { ProductRow } from '../../products/product.model';
import { CatalogText, CollectionProduct, CollectionEditorData } from '../catalog-management.model';
import { CatalogError, CatalogManagementService } from '../catalog-management.service';
import { AdminConfirm } from '../../shared/services/admin-confirm';

@Component({
  selector: 'app-collection-editor',
  imports: [
    BilingualFields,
    ReactiveFormsModule,
    TranslatePipe,
    RouterLink,
    FormFields,
    ImagePlaceholder,
    Dialog,
    Pagination,
    ImageCard,
  ],
  providers: [CatalogManagementService, ProductsService],
  templateUrl: './collection-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionEditor {
  protected readonly language = inject(LanguageService);
  private readonly currency = inject(DisplayCurrency);
  private readonly dialogs = inject(AdminConfirm);
  private readonly service = inject(CatalogManagementService);
  private readonly productService = inject(ProductsService);
  private readonly media = inject(AdminMedia);
  private readonly notifications = inject(NotificationService);
  private readonly document = inject(DOCUMENT);
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly routeId = computed(() => this.params().get('id'));
  private readonly newId = crypto.randomUUID();
  private readonly fb = inject(FormBuilder);
  protected readonly saving = signal(false);
  protected readonly uploading = signal(false);
  protected readonly error = signal('');
  protected readonly saved = signal<CollectionEditorData | null>(null);
  protected readonly state = resource({
    params: () => ({ id: this.routeId() }),
    loader: ({ params, abortSignal }) => this.service.editor(params.id, abortSignal),
  });
  protected readonly productItems = signal<readonly CollectionProduct[]>([]);
  protected readonly campaigns = signal<readonly string[]>([]);
  protected readonly form = this.fb.nonNullable.group({
    nameEn: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(200)]],
    nameAr: ['', Validators.maxLength(200)],
    slug: [
      '',
      [
        Validators.required,
        Validators.maxLength(160),
        Validators.pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      ],
    ],
    descriptionEn: ['', Validators.maxLength(10000)],
    descriptionAr: ['', Validators.maxLength(10000)],
    eyebrowEn: ['', Validators.maxLength(300)],
    eyebrowAr: ['', Validators.maxLength(300)],
    editorialEn: ['', Validators.maxLength(20000)],
    editorialAr: ['', Validators.maxLength(20000)],
    imageUrl: [''],
    altEn: ['', Validators.maxLength(300)],
    altAr: ['', Validators.maxLength(300)],
    seoTitleEn: ['', Validators.maxLength(200)],
    seoTitleAr: ['', Validators.maxLength(200)],
    seoDescriptionEn: ['', Validators.maxLength(160)],
    seoDescriptionAr: ['', Validators.maxLength(160)],
    visibility: ['draft'],
    featured: [false],
    mode: ['manual'],
    ruleCategoryId: [''],
    ruleNewArrivals: [false],
    displayOrder: new FormControl<number | null>(0, [
      Validators.required,
      Validators.min(0),
      Validators.max(1000000),
      Validators.pattern(/^\d+$/),
    ]),
  });
  protected readonly preview = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  protected readonly automatic = computed(() => this.preview().mode === 'automatic');
  private readonly identityView = viewChild<BilingualFields>('identityView');
  protected readonly identityFields = computed<readonly FormField[]>(() => [
    {
      kind: 'input',
      id: 'collection-name-en',
      labelKey: 'ADMIN.CATALOG.NAME_EN',
      control: this.form.controls.nameEn,
      direction: 'ltr',
      maxLength: 200,
    },
    {
      kind: 'input',
      id: 'collection-name-ar',
      labelKey: 'ADMIN.CATALOG.NAME_AR',
      control: this.form.controls.nameAr,
      direction: 'rtl',
      optional: true,
      maxLength: 200,
    },
    {
      kind: 'input',
      id: 'collection-slug',
      labelKey: 'ADMIN.CATALOG.SLUG',
      control: this.form.controls.slug,
      direction: 'ltr',
      fullWidth: true,
      readOnly: !!this.saved()?.collection,
      hintKey: this.saved()?.collection
        ? 'ADMIN.CATALOG.ROUTE_PRESERVED'
        : 'ADMIN.CATALOG.SLUG_HINT',
      maxLength: 160,
    },
    {
      kind: 'textarea',
      id: 'collection-description-en',
      labelKey: 'ADMIN.CATALOG.DESCRIPTION_EN',
      control: this.form.controls.descriptionEn,
      direction: 'ltr',
      optional: true,
      rows: 3,
      maxLength: 10000,
    },
    {
      kind: 'textarea',
      id: 'collection-description-ar',
      labelKey: 'ADMIN.CATALOG.DESCRIPTION_AR',
      control: this.form.controls.descriptionAr,
      direction: 'rtl',
      optional: true,
      rows: 3,
      maxLength: 10000,
    },
    {
      kind: 'input',
      id: 'collection-eyebrow-en',
      labelKey: 'ADMIN.CATALOG.EYEBROW_EN',
      control: this.form.controls.eyebrowEn,
      direction: 'ltr',
      optional: true,
      maxLength: 300,
    },
    {
      kind: 'input',
      id: 'collection-eyebrow-ar',
      labelKey: 'ADMIN.CATALOG.EYEBROW_AR',
      control: this.form.controls.eyebrowAr,
      direction: 'rtl',
      optional: true,
      maxLength: 300,
    },
  ]);
  protected readonly editorialFields: readonly FormField[] = [
    {
      kind: 'textarea',
      id: 'collection-editorial-en',
      labelKey: 'ADMIN.COLLECTIONS.EDITORIAL_EN',
      control: this.form.controls.editorialEn,
      direction: 'ltr',
      optional: true,
      rows: 7,
      maxLength: 20000,
    },
    {
      kind: 'textarea',
      id: 'collection-editorial-ar',
      labelKey: 'ADMIN.COLLECTIONS.EDITORIAL_AR',
      control: this.form.controls.editorialAr,
      direction: 'rtl',
      optional: true,
      rows: 7,
      maxLength: 20000,
    },
  ];
  protected readonly seoFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'collection-seo-title-en',
      labelKey: 'ADMIN.COLLECTIONS.SEO_TITLE_EN',
      control: this.form.controls.seoTitleEn,
      direction: 'ltr',
      optional: true,
      maxLength: 200,
    },
    {
      kind: 'input',
      id: 'collection-seo-title-ar',
      labelKey: 'ADMIN.COLLECTIONS.SEO_TITLE_AR',
      control: this.form.controls.seoTitleAr,
      direction: 'rtl',
      optional: true,
      maxLength: 200,
    },
    {
      kind: 'textarea',
      id: 'collection-seo-description-en',
      labelKey: 'ADMIN.COLLECTIONS.SEO_DESCRIPTION_EN',
      control: this.form.controls.seoDescriptionEn,
      direction: 'ltr',
      optional: true,
      maxLength: 160,
      rows: 3,
    },
    {
      kind: 'textarea',
      id: 'collection-seo-description-ar',
      labelKey: 'ADMIN.COLLECTIONS.SEO_DESCRIPTION_AR',
      control: this.form.controls.seoDescriptionAr,
      direction: 'rtl',
      optional: true,
      maxLength: 160,
      rows: 3,
    },
  ];
  protected readonly visibilityFields: readonly FormField[] = [
    {
      kind: 'select',
      id: 'collection-visibility',
      labelKey: 'ADMIN.CATALOG.STATUS',
      control: this.form.controls.visibility,
      options: [
        { value: 'draft', label: 'ADMIN.CATALOG.DRAFT' },
        { value: 'published', label: 'ADMIN.CATALOG.PUBLISHED' },
      ],
    },
    {
      kind: 'checkbox',
      id: 'collection-featured',
      labelKey: 'ADMIN.COLLECTIONS.FEATURED',
      hintKey: 'ADMIN.COLLECTIONS.FEATURED_HINT',
      control: this.form.controls.featured,
    },
    {
      kind: 'number',
      id: 'collection-order',
      labelKey: 'ADMIN.COLLECTIONS.ORDER',
      control: this.form.controls.displayOrder,
      min: 0,
      max: 1000000,
      step: 1,
    },
  ];
  protected readonly ruleFields = computed<readonly FormField[]>(() => [
    {
      kind: 'select',
      id: 'collection-rule-category',
      labelKey: 'ADMIN.COLLECTIONS.RULE_CATEGORY',
      control: this.form.controls.ruleCategoryId,
      options: [
        { value: '', label: 'ADMIN.COLLECTIONS.ANY_CATEGORY' },
        ...(this.saved()?.categories ?? []).map((c) => ({
          value: c.id,
          label: c.name,
          disabled: !c.active,
        })),
      ],
      filter: true,
    },
    {
      kind: 'checkbox',
      id: 'collection-rule-arrivals',
      labelKey: 'ADMIN.COLLECTIONS.RULE_ARRIVALS',
      control: this.form.controls.ruleNewArrivals,
    },
  ]);
  private readonly coverUpload = new FormControl<readonly File[]>([], { nonNullable: true });
  private readonly campaignUpload = new FormControl<readonly File[]>([], { nonNullable: true });
  protected readonly coverFields: readonly FormField[] = [
    {
      kind: 'file',
      id: 'collection-cover-upload',
      labelKey: 'ADMIN.CATALOG.COVER_IMAGE',
      control: this.coverUpload,
      accept: 'image/jpeg,image/png,image/webp',
      hintKey: 'ADMIN.CATALOG.UPLOAD_HINT',
    },
  ];
  protected readonly campaignFields: readonly FormField[] = [
    {
      kind: 'file',
      id: 'collection-campaign-upload',
      labelKey: 'ADMIN.COLLECTIONS.CAMPAIGN_IMAGES',
      control: this.campaignUpload,
      accept: 'image/jpeg,image/png,image/webp',
      multiple: true,
      hintKey: 'ADMIN.COLLECTIONS.CAMPAIGN_HINT',
    },
  ];
  protected readonly picker = signal(false);
  protected readonly library = signal<'cover' | 'campaign' | null>(null);
  protected readonly libraryPage = signal(0);
  protected readonly previousPage = (page: number) => Math.max(0, page - 1);
  protected readonly nextPage = (page: number) => page + 1;
  protected readonly libraryImages = resource({
    params: () => (this.library() ? { page: this.libraryPage() } : undefined),
    loader: ({ params, abortSignal }) => this.media.list(params.page * 24, abortSignal),
  });
  protected chooseMedia(url: string): void {
    if (this.library() === 'cover') this.form.controls.imageUrl.setValue(url);
    else if (!this.campaigns().includes(url) && this.campaigns().length < 8)
      this.campaigns.update((items) => [...items, url]);
    this.form.markAsDirty();
    this.library.set(null);
  }
  protected readonly pickerSearch = new FormControl('', { nonNullable: true });
  protected readonly pickerFields: readonly FormField[] = [
    {
      kind: 'input',
      type: 'search',
      id: 'collection-product-search',
      labelKey: 'ADMIN.PRODUCT_EDITOR.SEARCH',
      control: this.pickerSearch,
      maxLength: 120,
      icon: 'pi-search',
      hideLabel: true,
      placeholderKey: 'ADMIN.PRODUCT_EDITOR.SEARCH',
    },
  ];
  protected readonly productQuery = signal({ search: '', page: 1, size: 10 });
  protected readonly candidates = resource({
    params: () => (this.picker() ? this.productQuery() : undefined),
    loader: ({ params, abortSignal }) =>
      this.productService.list(params.search, 'all', params.page, params.size, abortSignal),
  });
  protected readonly candidateRows = computed(() =>
    this.candidates.hasValue() ? this.candidates.value().items : [],
  );
  protected readonly candidateTotal = signal(0);
  constructor() {
    effect(() => {
      if (this.state.hasValue()) {
        const data = this.state.value();
        untracked(() => this.populate(data));
      }
    });
    effect(() => {
      if (this.candidates.hasValue()) this.candidateTotal.set(this.candidates.value().total);
    });
    this.pickerSearch.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) =>
        this.productQuery.set({ search: search.trim().slice(0, 120), page: 1, size: 10 }),
      );
    this.coverUpload.valueChanges.pipe(takeUntilDestroyed()).subscribe((files) => {
      if (files.length) void this.upload(files, false);
    });
    this.campaignUpload.valueChanges.pipe(takeUntilDestroyed()).subscribe((files) => {
      if (files.length) void this.upload(files, true);
    });
  }
  private populate(data: CollectionEditorData): void {
    this.saved.set(data);
    const c = data.collection;
    this.form.reset({
      nameEn: c?.name.en ?? '',
      nameAr: c?.name.ar ?? '',
      slug: c?.slug ?? '',
      descriptionEn: c?.description.en ?? '',
      descriptionAr: c?.description.ar ?? '',
      eyebrowEn: c?.eyebrow.en ?? '',
      eyebrowAr: c?.eyebrow.ar ?? '',
      editorialEn: c?.editorial.en ?? '',
      editorialAr: c?.editorial.ar ?? '',
      imageUrl: c?.imageUrl ?? '',
      altEn: c?.imageAlt.en ?? '',
      altAr: c?.imageAlt.ar ?? '',
      seoTitleEn: c?.seoTitle.en ?? '',
      seoTitleAr: c?.seoTitle.ar ?? '',
      seoDescriptionEn: c?.seoDescription.en ?? '',
      seoDescriptionAr: c?.seoDescription.ar ?? '',
      visibility: c?.published ? 'published' : 'draft',
      featured: c?.featured ?? false,
      mode: c?.automatic ? 'automatic' : 'manual',
      ruleCategoryId: c?.ruleCategoryId ?? '',
      ruleNewArrivals: c?.ruleNewArrivals ?? false,
      displayOrder: c?.displayOrder ?? 0,
    });
    this.productItems.set(data.products);
    this.campaigns.set(c?.campaignImages ?? []);
    this.form.markAsPristine();
  }
  protected label(value: CatalogText): string {
    return value[this.language.language()] || value.en;
  }
  protected previewName(): string {
    const p = this.preview();
    return this.language.language() === 'ar' ? p.nameAr || p.nameEn || '' : p.nameEn || '';
  }
  protected previewDescription(): string {
    const p = this.preview();
    return this.language.language() === 'ar'
      ? p.descriptionAr || p.descriptionEn || ''
      : p.descriptionEn || '';
  }
  protected mode(value: string): void {
    if (this.saving() || this.uploading()) return;
    this.form.controls.mode.setValue(value);
    this.form.markAsDirty();
  }
  protected hasProduct(id: string): boolean {
    return this.productItems().some((p) => p.id === id);
  }
  protected addProduct(p: ProductRow): void {
    if (this.hasProduct(p.id) || this.productItems().length >= 200) return;
    this.productItems.update((items) => [
      ...items,
      {
        id: p.id,
        name: p.name,
        imageUrl: p.imageUrl,
        currency: p.currency,
        price: p.price,
        published: p.published,
        available: p.availableCount > 0,
      },
    ]);
    this.form.markAsDirty();
  }
  protected async removeProduct(id: string): Promise<void> {
    if (!(await this.dialogs.delete())) return;
    this.productItems.update((items) => items.filter((p) => p.id !== id));
    this.form.markAsDirty();
  }
  protected moveProduct(index: number, direction: -1 | 1): void {
    const items = [...this.productItems()];
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target], items[index]];
    this.productItems.set(items);
    this.form.markAsDirty();
  }
  protected removeCampaign(index: number): void {
    this.campaigns.update((items) => items.filter((_, i) => i !== index));
    this.form.markAsDirty();
  }
  /** Key of the image being replaced ('cover' or 'campaign-<index>'), for its progress state. */
  protected readonly replacing = signal<string | null>(null);
  protected replaceCover(file: File): void {
    void this.replace(file, 'cover', (url) => this.form.controls.imageUrl.setValue(url));
  }
  protected replaceCampaign(index: number, file: File): void {
    void this.replace(file, 'campaign-' + index, (url) =>
      this.campaigns.update((items) => items.map((item, i) => (i === index ? url : item))),
    );
  }
  protected moveCampaign(index: number, direction: -1 | 1): void {
    const items = [...this.campaigns()];
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target], items[index]];
    this.campaigns.set(items);
    this.form.markAsDirty();
  }
  private async replace(file: File, key: string, apply: (url: string) => void): Promise<void> {
    if (this.saving() || this.uploading()) return;
    this.uploading.set(true);
    this.replacing.set(key);
    this.coverUpload.disable();
    this.campaignUpload.disable();
    this.error.set('');
    try {
      apply(await this.media.upload(file));
      this.form.markAsDirty();
    } catch (error) {
      this.error.set(
        'ADMIN.CATALOG.' + (error instanceof AdminMediaError ? error.key : 'UPLOAD_ERROR'),
      );
    } finally {
      this.coverUpload.enable();
      this.campaignUpload.enable();
      this.replacing.set(null);
      this.uploading.set(false);
    }
  }
  protected removeCover(): void {
    this.form.controls.imageUrl.setValue('');
    this.form.markAsDirty();
  }
  protected changePage(event: PaginationChange): void {
    this.productQuery.update((q) => ({ ...q, page: event.page, size: event.pageSize }));
  }
  protected money(p: CollectionProduct): string {
    return p.price === null ? '—' : this.currency.format(p.price, p.currency);
  }
  protected loadError(): string {
    const error = this.state.error();
    return 'ADMIN.CATALOG.' + (error instanceof CatalogError ? error.key : 'REQUEST_ERROR');
  }
  private async upload(files: readonly File[], campaign: boolean): Promise<void> {
    if (this.saving() || this.uploading()) return;
    if (campaign && files.length + this.campaigns().length > 8) {
      this.error.set('ADMIN.COLLECTIONS.IMAGE_LIMIT');
      this.campaignUpload.setValue([], { emitEvent: false });
      return;
    }
    this.uploading.set(true);
    this.coverUpload.disable();
    this.campaignUpload.disable();
    this.error.set('');
    try {
      for (const file of files) {
        const url = await this.media.upload(file);
        if (campaign) this.campaigns.update((items) => [...items, url]);
        else this.form.controls.imageUrl.setValue(url);
        this.form.markAsDirty();
      }
    } catch (error) {
      this.error.set(
        'ADMIN.CATALOG.' + (error instanceof AdminMediaError ? error.key : 'UPLOAD_ERROR'),
      );
    } finally {
      this.coverUpload.setValue([], { emitEvent: false });
      this.campaignUpload.setValue([], { emitEvent: false });
      this.coverUpload.enable();
      this.campaignUpload.enable();
      this.uploading.set(false);
    }
  }
  protected async save(publish: boolean): Promise<void> {
    if (this.saving() || this.uploading() || !this.saved()) return;
    this.form.markAllAsTouched();
    this.error.set('');
    if (this.form.invalid) {
      this.identityView()?.focusInvalid();
      this.document.querySelector<HTMLElement>('input.ng-invalid,textarea.ng-invalid')?.focus();
      return;
    }
    const v = this.form.getRawValue();
    if (v.mode === 'automatic' && !v.ruleCategoryId && !v.ruleNewArrivals) {
      this.error.set('ADMIN.COLLECTIONS.RULE_REQUIRED');
      return;
    }
    this.saving.set(true);
    this.form.disable();
    this.coverUpload.disable();
    this.campaignUpload.disable();
    try {
      const c = this.saved()?.collection;
      const data = await this.service.saveEditor(
        c?.id ?? this.newId,
        c?.version ?? null,
        this.saved()?.membershipVersion ?? '',
        {
          slug: v.slug,
          name: { en: v.nameEn.trim(), ar: v.nameAr.trim() },
          description: { en: v.descriptionEn, ar: v.descriptionAr },
          eyebrow: { en: v.eyebrowEn, ar: v.eyebrowAr },
          imageUrl: v.imageUrl,
          imageAlt: { en: v.altEn, ar: v.altAr },
          published: publish,
          editorial: { en: v.editorialEn, ar: v.editorialAr },
          campaignImages: this.campaigns(),
          seoTitle: { en: v.seoTitleEn, ar: v.seoTitleAr },
          seoDescription: { en: v.seoDescriptionEn, ar: v.seoDescriptionAr },
          displayOrder: v.displayOrder ?? 0,
          featured: v.featured,
          automatic: v.mode === 'automatic',
          ruleCategoryId: v.ruleCategoryId,
          ruleNewArrivals: v.ruleNewArrivals,
          productIds: this.productItems().map((p) => p.id),
        },
      );
      this.populate(data);
      this.notifications.success('ADMIN.CATALOG.SAVED');
      if (!this.routeId())
        await this.router.navigate(
          ['/admin/categories-collections/collections', data.collection?.id],
          { replaceUrl: true },
        );
    } catch (error) {
      this.error.set(
        'ADMIN.CATALOG.' + (error instanceof CatalogError ? error.key : 'REQUEST_ERROR'),
      );
    } finally {
      this.form.enable();
      this.coverUpload.enable();
      this.campaignUpload.enable();
      this.saving.set(false);
    }
  }
  canLeave(): boolean | Promise<boolean> {
    if (this.saving() || this.uploading()) return false;
    return !this.form.dirty || this.dialogs.leave();
  }
}

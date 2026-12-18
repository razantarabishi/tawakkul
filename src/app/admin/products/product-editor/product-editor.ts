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
import {
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TableModule } from 'primeng/table';
import { Dialog } from 'primeng/dialog';
import { ColorPicker } from 'primeng/colorpicker';
import { LanguageService } from '../../../shared/services/language.service';
import { NotificationService } from '../../../shared/services/notification.service';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { AdminProduct, ProductImage, ProductVariant, LocalizedText, ProductOption } from '../product.model';
import { ProductError, ProductsService } from '../products.service';
import { createProductPageForm } from '../product-page-content';
import { ProductContentFields } from './product-content-fields';
import { ImageCard } from '../../shared/components/image-card/image-card';
import { AdminConfirm } from '../../shared/services/admin-confirm';

function variantGroup(value?: ProductVariant) {
  return new FormGroup({
    id: new FormControl(value?.id ?? crypto.randomUUID(), { nonNullable: true }),
    sku: new FormControl(value?.sku ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    colorId: new FormControl(value?.colorId ?? '', { nonNullable: true }),
    sizeId: new FormControl(value?.sizeId ?? '', { nonNullable: true }),
    price: new FormControl<number | null>(value?.price ?? null, [
      Validators.required,
      Validators.min(0),
      Validators.max(9999999999.99),
    ]),
    inStock: new FormControl(value?.inStock ?? false, { nonNullable: true }),
    enabled: new FormControl(value?.enabled ?? true, { nonNullable: true }),
  });
}
function imageGroup(value?: ProductImage) {
  return new FormGroup({
    id: new FormControl(value?.id ?? crypto.randomUUID(), { nonNullable: true }),
    url: new FormControl(value?.url ?? '', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.maxLength(2048),
        Validators.pattern(/^https:\/\/\S+$/),
      ],
    }),
    altEn: new FormControl(value?.alt.en ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(300)],
    }),
    altAr: new FormControl(value?.alt.ar ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(300)],
    }),
    enabled: new FormControl(value?.enabled ?? true, { nonNullable: true }),
  });
}
type VariantFieldKey = 'sku' | 'color' | 'size' | 'price' | 'inStock' | 'enabled';
@Component({
  selector: 'app-product-editor',
  imports: [
    TranslatePipe,
    RouterLink,
    ReactiveFormsModule,
    FormFields,
    TableModule,
    ProductContentFields,
    Dialog,
    ColorPicker,
    ImageCard,
  ],
  providers: [ProductsService],
  templateUrl: './product-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductEditor {
  protected readonly language = inject(LanguageService);
  private readonly dialogs = inject(AdminConfirm);
  private readonly service = inject(ProductsService);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly notifications = inject(NotificationService);
  private readonly document = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly routeId = computed(() => this.params().get('id'));
  private readonly newId = crypto.randomUUID();
  private readonly fb = inject(FormBuilder);
  protected readonly variants = new FormArray<ReturnType<typeof variantGroup>>([]);
  protected readonly images = new FormArray<ReturnType<typeof imageGroup>>([]);
  protected readonly form = this.fb.nonNullable.group({
    nameEn: ['', [Validators.required, Validators.maxLength(200), Validators.pattern(/\S/)]],
    nameAr: ['', [Validators.maxLength(200)]],
    slug: [
      '',
      [
        Validators.required,
        Validators.maxLength(160),
        Validators.pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      ],
    ],
    descriptionEn: ['', [Validators.maxLength(10000)]],
    descriptionAr: ['', [Validators.maxLength(10000)]],
    categoryId: ['', Validators.required],
    currency: ['', [Validators.required, Validators.pattern(/^[A-Z]{3}$/)]],
    imageUrl: ['', [Validators.maxLength(2048), Validators.pattern(/^https:\/\/\S+$/)]],
    isNewArrival: [false],
    collections: this.fb.nonNullable.control<string[]>([]),
    variants: this.variants,
    images: this.images,
    content: createProductPageForm(this.fb),
  });
  protected readonly saved = signal<AdminProduct | null>(null);
  protected readonly saving = signal(false);
  private readonly galleryUploading = signal(false);
  private readonly contentUploads = signal(0);
  protected readonly uploading = computed(
    () => this.galleryUploading() || this.contentUploads() > 0,
  );
  private readonly uploadControl = new FormControl<readonly File[]>([], { nonNullable: true });
  protected readonly uploadFields = computed<readonly FormField[]>(() => [
    {
      kind: 'file',
      id: 'product-upload',
      labelKey:
        'ADMIN.PRODUCT_EDITOR.' +
        (this.saving() ? 'SAVING' : this.uploading() ? 'UPLOADING' : 'UPLOAD'),
      control: this.uploadControl,
      accept: 'image/jpeg,image/png,image/webp',
      multiple: true,
    },
  ]);
  private variantFieldCache = new WeakMap<
    ReturnType<typeof variantGroup>,
    Readonly<Record<VariantFieldKey, readonly FormField[]>>
  >();
  protected readonly errorKey = signal('');
  private readonly generalFieldsView = viewChild(FormFields);
  protected readonly state = resource({
    params: () => this.routeId(),
    loader: async ({ params, abortSignal }) => {
      if (params && !/^[0-9a-f-]{36}$/i.test(params)) throw new ProductError('NOT_FOUND');
      const [options, product] = await Promise.all([
        this.service.options(abortSignal),
        params ? this.service.detail(params, abortSignal) : Promise.resolve(null),
      ]);
      if (params && !product) throw new ProductError('NOT_FOUND');
      return { options, product };
    },
  });
  protected readonly options = computed(() =>
    this.state.hasValue() ? this.state.value().options : null,
  );
  private readonly createdColors = signal<readonly ProductOption[]>([]);
  private readonly colors = computed(() => {
    const colors = new Map((this.options()?.colors ?? []).map((color) => [color.id, color]));
    for (const color of this.createdColors()) colors.set(color.id, color);
    return [...colors.values()].sort((a, b) => a.label.localeCompare(b.label));
  });
  protected readonly colorDialog = signal(false);
  protected readonly savingColor = signal(false);
  protected readonly colorError = signal('');
  protected readonly colorForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(80), Validators.pattern(/\S/)]],
    hexCode: ['#801e3e', [Validators.required, Validators.pattern(/^#[0-9a-f]{6}$/i)]],
  });
  protected readonly pickerColor = new FormControl('801e3e', { nonNullable: true });
  protected readonly colorFields: readonly FormField[] = [
    { kind: 'input', id: 'new-color-name', labelKey: 'ADMIN.PRODUCT_EDITOR.COLOR_NAME',
      control: this.colorForm.controls.name, maxLength: 80 },
    { kind: 'input', id: 'new-color-hex', labelKey: 'ADMIN.PRODUCT_EDITOR.COLOR_HEX',
      control: this.colorForm.controls.hexCode, direction: 'ltr', maxLength: 7,
      errorKey: 'ADMIN.PRODUCT_EDITOR.COLOR_HEX_INVALID' },
  ];
  private colorTarget: ReturnType<typeof variantGroup> | null = null;
  private colorRequestId = '';

  protected openColor(variant: ReturnType<typeof variantGroup>): void {
    if (this.saving() || this.savingColor() || this.colorDialog()) return;
    this.colorTarget = variant;
    this.colorRequestId = crypto.randomUUID();
    this.colorError.set('');
    this.colorForm.reset({ name: '', hexCode: '#801e3e' });
    this.colorDialog.set(true);
  }
  protected closeColor(): void {
    if (!this.savingColor()) this.colorDialog.set(false);
  }
  protected restoreColorFocus(): void {
    if (this.colorTarget) {
      this.document.getElementById('variant-color-' + this.colorTarget.controls.id.value)?.focus();
      this.colorTarget = null;
    }
  }
  protected async saveColor(): Promise<void> {
    if (this.savingColor() || !this.colorTarget) return;
    this.colorError.set('');
    this.colorForm.markAllAsTouched();
    if (this.colorForm.invalid) {
      this.document.getElementById(this.colorForm.controls.name.invalid ? 'new-color-name' : 'new-color-hex')?.focus();
      return;
    }
    const { name, hexCode } = this.colorForm.getRawValue();
    if (this.colors().some((color) => color.label.trim().toLowerCase() === name.trim().toLowerCase())) {
      this.colorError.set('COLOR_DUPLICATE');
      return;
    }
    this.savingColor.set(true);
    this.colorForm.disable();
    this.pickerColor.disable();
    try {
      const color = await this.service.addColor(this.colorRequestId, name, hexCode);
      this.createdColors.update((colors) => [...colors, color]);
      this.variantFieldCache = new WeakMap();
      if (this.variants.controls.includes(this.colorTarget)) {
        this.colorTarget.controls.colorId.setValue(color.id);
        this.colorTarget.controls.colorId.markAsDirty();
      }
      this.colorDialog.set(false);
      this.notifications.success('ADMIN.PRODUCT_EDITOR.COLOR_ADDED');
    } catch (error) {
      this.colorError.set(error instanceof ProductError && error.key === 'DUPLICATE'
        ? 'COLOR_DUPLICATE' : error instanceof ProductError && error.key === 'ACCESS_ERROR'
          ? 'ACCESS_ERROR' : 'COLOR_SAVE_ERROR');
    } finally {
      this.colorForm.enable();
      this.pickerColor.enable();
      this.savingColor.set(false);
    }
  }
  protected readonly generalFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'product-name-en',
      labelKey: 'ADMIN.PRODUCT_EDITOR.NAME_EN',
      control: this.form.controls.nameEn,
      maxLength: 200,
      direction: 'ltr',
    },
    {
      kind: 'input',
      id: 'product-name-ar',
      labelKey: 'ADMIN.PRODUCT_EDITOR.NAME_AR',
      control: this.form.controls.nameAr,
      maxLength: 200,
      direction: 'rtl',
      optional: true,
    },
    {
      kind: 'input',
      id: 'product-slug',
      labelKey: 'ADMIN.PRODUCT_EDITOR.SLUG',
      hintKey: 'ADMIN.PRODUCT_EDITOR.SLUG_HINT',
      control: this.form.controls.slug,
      maxLength: 160,
      direction: 'ltr',
      fullWidth: true,
    },
    {
      kind: 'textarea',
      id: 'product-description-en',
      labelKey: 'ADMIN.PRODUCT_EDITOR.DESCRIPTION_EN',
      control: this.form.controls.descriptionEn,
      maxLength: 10000,
      direction: 'ltr',
      optional: true,
    },
    {
      kind: 'textarea',
      id: 'product-description-ar',
      labelKey: 'ADMIN.PRODUCT_EDITOR.DESCRIPTION_AR',
      control: this.form.controls.descriptionAr,
      maxLength: 10000,
      direction: 'rtl',
      optional: true,
    },
  ];
  protected localizedGeneralFields(locale: string): readonly FormField[] {
    return this.generalFields.filter(
      (field) => !field.fullWidth && field.direction === (locale === 'ar' ? 'rtl' : 'ltr'),
    );
  }
  protected readonly sharedGeneralFields = this.generalFields.filter((field) => field.fullWidth);
  protected readonly organizationFields = computed<readonly FormField[]>(() => [
    {
      kind: 'select',
      id: 'product-category',
      labelKey: 'ADMIN.PRODUCT_EDITOR.CATEGORY',
      control: this.form.controls.categoryId,
      options: (this.options()?.categories ?? []).map((c) => ({
        value: c.id,
        label: c.label,
        disabled: !c.active,
      })),
      filter: true,
      placeholderKey: 'ADMIN.PRODUCT_EDITOR.SELECT_CATEGORY',
    },
    {
      kind: 'input',
      id: 'product-currency',
      labelKey: 'ADMIN.PRODUCT_EDITOR.CURRENCY',
      hintKey: 'ADMIN.PRODUCT_EDITOR.CURRENCY_HINT',
      control: this.form.controls.currency,
      readOnly: true,
      direction: 'ltr',
    },
    {
      kind: 'checkbox',
      id: 'product-new-arrival',
      labelKey: 'ADMIN.PRODUCT_EDITOR.NEW_ARRIVAL',
      control: this.form.controls.isNewArrival,
    },
  ]);
  protected readonly collectionFields = computed<readonly FormField[]>(() => [
    {
      kind: 'checkbox-group',
      id: 'product-collections',
      labelKey: 'ADMIN.PRODUCT_EDITOR.COLLECTIONS',
      hideLabel: true,
      control: this.form.controls.collections,
      options: (this.options()?.collections ?? []).map((collection) => ({
        value: collection.id,
        label: this.label(collection.name),
        disabled: collection.automatic,
      })),
    },
  ]);

  protected variantFields(
    variant: ReturnType<typeof variantGroup>,
    key: VariantFieldKey,
  ): readonly FormField[] {
    let fields = this.variantFieldCache.get(variant);
    if (!fields) {
      const id = variant.controls.id.value;
      fields = {
        sku: [
          {
            kind: 'input',
            id: 'variant-sku-' + id,
            labelKey: 'ADMIN.PRODUCT_EDITOR.SKU',
            control: variant.controls.sku,
            maxLength: 100,
            direction: 'ltr',
            hideLabel: true,
          },
        ],
        color: [
          {
            kind: 'select',
            id: 'variant-color-' + id,
            labelKey: 'ADMIN.PRODUCT_EDITOR.COLOR',
            actionLabelKey: 'ADMIN.PRODUCT_EDITOR.ADD_COLOR',
            control: variant.controls.colorId,
            hideLabel: true,
            options: [
              { value: '', label: 'ADMIN.PRODUCT_EDITOR.NONE' },
              ...this.colors().map((option) => ({
                value: option.id,
                label: option.label,
                swatch: option.swatch,
                disabled: !option.active,
              })),
            ],
          },
        ],
        size: [
          {
            kind: 'select',
            id: 'variant-size-' + id,
            labelKey: 'ADMIN.PRODUCT_EDITOR.SIZE',
            control: variant.controls.sizeId,
            hideLabel: true,
            options: [
              { value: '', label: 'ADMIN.PRODUCT_EDITOR.NONE' },
              ...(this.options()?.sizes ?? []).map((option) => ({
                value: option.id,
                label: option.label,
                disabled: !option.active,
              })),
            ],
          },
        ],
        price: [
          {
            kind: 'number',
            id: 'variant-price-' + id,
            labelKey: 'ADMIN.PRODUCT_EDITOR.PRICE',
            control: variant.controls.price,
            min: 0,
            max: 9999999999.99,
            step: 0.01,
            direction: 'ltr',
            hideLabel: true,
          },
        ],
        inStock: [
          {
            kind: 'checkbox',
            id: 'variant-stock-' + id,
            labelKey: 'ADMIN.PRODUCT_EDITOR.IN_STOCK',
            control: variant.controls.inStock,
            hideLabel: true,
          },
        ],
        enabled: [
          {
            kind: 'checkbox',
            id: 'variant-enabled-' + id,
            labelKey: 'ADMIN.PRODUCT_EDITOR.ENABLED',
            control: variant.controls.enabled,
            hideLabel: true,
          },
        ],
      };
      this.variantFieldCache.set(variant, fields);
    }
    return fields[key];
  }
  constructor() {
    this.pickerColor.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      this.colorForm.controls.hexCode.setValue('#' + value);
    });
    this.colorForm.controls.hexCode.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      if (/^#[0-9a-f]{6}$/i.test(value)) this.pickerColor.setValue(value.slice(1), { emitEvent: false });
    });
    this.uploadControl.valueChanges.pipe(takeUntilDestroyed()).subscribe((files) => {
      if (files.length) void this.upload(files);
    });
    effect(() => {
      if (this.saving() || this.uploading()) this.uploadControl.disable({ emitEvent: false });
      else this.uploadControl.enable({ emitEvent: false });
    });
    effect(() => {
      if (this.state.hasValue()) {
        const value = this.state.value();
        untracked(() => this.populate(value.product, value.options.currency));
      }
    });
  }
  private populate(product: AdminProduct | null, currency: string | null): void {
    this.saved.set(product);
    this.variants.clear();
    this.images.clear();
    this.form.reset({
      nameEn: product?.name.en ?? '',
      nameAr: product?.name.ar ?? '',
      slug: product?.slug ?? '',
      descriptionEn: product?.description.en ?? '',
      descriptionAr: product?.description.ar ?? '',
      categoryId: product?.categoryId ?? '',
      currency: product?.currency ?? currency ?? '',
      imageUrl: product?.imageUrl ?? '',
      isNewArrival: product?.isNewArrival ?? false,
      collections: [...(product?.collections ?? [])],
    });
    this.form.setControl('content', createProductPageForm(this.fb, product?.content));
    for (const variant of product?.variants ?? []) this.variants.push(variantGroup(variant));
    if (!this.variants.length) this.variants.push(variantGroup());
    for (const image of product?.images ?? []) if (image.url) this.images.push(imageGroup(image));
    this.form.markAsPristine();
  }
  protected contentUploadBusy(busy: boolean): void {
    this.contentUploads.update((count) => count + (busy ? 1 : -1));
  }
  protected generateSlug(): void {
    const slug = this.form.controls.nameEn.value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 160);
    this.form.controls.slug.setValue(slug);
    this.form.controls.slug.markAsDirty();
    this.form.markAsDirty();
  }
  protected addVariant(): void {
    if (this.variants.length < 100) {
      this.variants.push(variantGroup());
      this.form.markAsDirty();
    }
  }
  // The saved array order is the storefront display order.
  protected moveVariant(index: number, delta: -1 | 1): void {
    const target = index + delta;
    if (target < 0 || target >= this.variants.length) return;
    const control = this.variants.at(index);
    this.variants.removeAt(index, { emitEvent: false });
    this.variants.insert(target, control);
    this.form.markAsDirty();
  }
  protected moveImage(index: number, delta: -1 | 1): void {
    const target = index + delta;
    if (target < 0 || target >= this.images.length) return;
    const control = this.images.at(index);
    this.images.removeAt(index, { emitEvent: false });
    this.images.insert(target, control);
    this.form.markAsDirty();
  }
  protected async removeVariant(index: number): Promise<void> {
    if (this.variants.length > 1 && (await this.dialogs.delete())) {
      this.variants.removeAt(index);
      this.form.markAsDirty();
    }
  }
  protected removeImage(index: number): void {
    const previousUrl = this.images.at(index).controls.url.value;
    this.images.removeAt(index);
    if (this.form.controls.imageUrl.value === previousUrl) {
      this.form.controls.imageUrl.setValue(
        this.images.controls.find((image) => image.controls.enabled.value)?.controls.url.value ??
          '',
      );
    }
    this.form.markAsDirty();
  }
  protected imageFields(image: ReturnType<typeof imageGroup>): readonly FormField[] {
    const id = image.controls.id.value;
    return [
      {
        kind: 'checkbox',
        id: 'image-enabled-' + id,
        labelKey: 'ADMIN.PRODUCT_EDITOR.IMAGE_ENABLED',
        control: image.controls.enabled,
      },
    ];
  }
  protected setCover(url: string): void {
    this.form.controls.imageUrl.setValue(url);
    this.form.markAsDirty();
  }
  protected readonly optimizedImages = signal<ReadonlySet<string>>(new Set());
  protected canOptimize(url: string): boolean {
    return this.service.canOptimize(url);
  }
  protected async optimizeGalleryImage(image: ReturnType<typeof imageGroup>): Promise<void> {
    if (this.uploading() || this.saving()) return;
    const previous = image.controls.url.value;
    this.galleryUploading.set(true);
    this.errorKey.set('');
    try {
      const result = await this.service.optimizeImage(previous);
      if (result.url !== previous) {
        image.controls.url.setValue(result.url);
        if (this.form.controls.imageUrl.value === previous)
          this.form.controls.imageUrl.setValue(result.url);
        this.form.markAsDirty();
      }
      this.optimizedImages.update((urls) => new Set([...urls, result.url]));
      this.notifications.success(
        result.originalBytes > result.optimizedBytes
          ? 'ADMIN.CATALOG.OPTIMIZE_SAVED_HINT'
          : 'ADMIN.CATALOG.IMAGE_ALREADY_OPTIMIZED',
      );
    } catch (error) {
      this.errorKey.set(error instanceof ProductError ? error.key : 'UPLOAD_ERROR');
    } finally {
      this.galleryUploading.set(false);
    }
  }
  /** Id of the gallery image being replaced, to show its progress. */
  protected readonly replacingImage = signal<string | null>(null);
  /** Uploads a new file in place of an image, keeping its position, description and cover status. */
  protected async replaceImage(
    image: ReturnType<typeof imageGroup>,
    file: File,
  ): Promise<void> {
    if (this.uploading() || this.saving()) return;
    const previous = image.controls.url.value;
    this.galleryUploading.set(true);
    this.replacingImage.set(image.controls.id.value);
    this.errorKey.set('');
    try {
      const url = await this.service.upload(file);
      image.controls.url.setValue(url);
      image.controls.url.markAsDirty();
      if (this.form.controls.imageUrl.value === previous) {
        this.form.controls.imageUrl.setValue(url);
        this.form.controls.imageUrl.markAsDirty();
      }
      this.form.markAsDirty();
    } catch (error) {
      this.errorKey.set(error instanceof ProductError ? error.key : 'UPLOAD_ERROR');
    } finally {
      this.replacingImage.set(null);
      this.galleryUploading.set(false);
    }
  }
  private async upload(files: readonly File[]): Promise<void> {
    if (this.uploading() || this.saving()) return;
    if (files.length + this.images.length > 12) {
      this.errorKey.set('IMAGE_LIMIT');
      this.uploadControl.setValue([], { emitEvent: false });
      return;
    }
    this.galleryUploading.set(true);
    this.errorKey.set('');
    const firstGalleryUpload = !this.images.controls.some(
      (image) => image.controls.url.valid && image.controls.url.value,
    );
    let coverAssigned = false;
    try {
      for (const file of files) {
        const url = await this.service.upload(file);
        this.images.push(
          imageGroup({
            id: crypto.randomUUID(),
            url,
            alt: { en: this.form.controls.nameEn.value, ar: this.form.controls.nameAr.value },
            enabled: true,
          }),
        );
        if (!coverAssigned && (firstGalleryUpload || !this.form.controls.imageUrl.value)) {
          this.form.controls.imageUrl.setValue(url);
          this.form.controls.imageUrl.markAsDirty();
          coverAssigned = true;
        }
        this.form.markAsDirty();
      }
    } catch (error) {
      this.errorKey.set(error instanceof ProductError ? error.key : 'UPLOAD_ERROR');
    } finally {
      this.uploadControl.setValue([], { emitEvent: false });
      this.galleryUploading.set(false);
    }
  }
  protected async save(publish: boolean): Promise<void> {
    if (this.saving() || this.uploading() || this.colorDialog() || this.savingColor() || !this.state.hasValue()) return;
    this.errorKey.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid || !this.variants.length) {
      this.errorKey.set('VALIDATION');
      this.generalFieldsView()?.focusInvalid();
      this.document
        .querySelector<HTMLElement>('input.ng-invalid,select.ng-invalid,textarea.ng-invalid')
        ?.focus();
      return;
    }
    const value = this.form.getRawValue();
    const combinations = new Set<string>();
    const skus = new Set<string>();
    for (const variant of value.variants) {
      const key = variant.colorId + '|' + variant.sizeId;
      if (
        combinations.has(key) ||
        skus.has(variant.sku.trim()) ||
        variant.price === null ||
        Math.round(variant.price * 100) / 100 !== variant.price
      ) {
        this.errorKey.set('VARIANT_INVALID');
        return;
      }
      combinations.add(key);
      skus.add(variant.sku.trim());
    }
    if (
      publish &&
      (!this.options()?.categories.some((c) => c.id === value.categoryId && c.active) ||
        !this.options()?.collections.some(
          (c) =>
            ((!c.automatic && value.collections.includes(c.id)) ||
              (c.automatic &&
                (!c.ruleCategoryId || c.ruleCategoryId === value.categoryId) &&
                (!c.ruleNewArrivals || value.isNewArrival))) &&
            c.active &&
            c.currency === value.currency,
        ) ||
        !value.variants.some((v) => v.enabled))
    ) {
      this.errorKey.set('PUBLISH_REQUIREMENTS');
      return;
    }
    const variants: ProductVariant[] = value.variants.map((v) => ({
      id: v.id,
      sku: v.sku.trim(),
      price: v.price ?? 0,
      colorId: v.colorId || null,
      sizeId: v.sizeId || null,
      inStock: v.inStock,
      enabled: v.enabled,
    }));
    this.saving.set(true);
    this.form.disable();
    try {
      const product = await this.service.save(
        this.saved()?.id ?? this.newId,
        this.saved()?.updatedAt ?? null,
        {
          slug: value.slug,
          name: { en: value.nameEn.trim(), ar: value.nameAr.trim() },
          description: { en: value.descriptionEn, ar: value.descriptionAr },
          categoryId: value.categoryId,
          currency: value.currency,
          imageUrl: value.imageUrl,
          isNewArrival: value.isNewArrival,
          collections: value.collections,
          variants,
          images: value.images.map((i) => ({
            id: i.id,
            url: i.url,
            alt: { en: i.altEn, ar: i.altAr },
            enabled: i.enabled,
          })),
          ...(this.options()?.pageContent && this.form.controls.content.dirty
            ? { content: value.content }
            : {}),
        },
        publish,
      );
      this.populate(product, product.currency);
      this.notifications.success(
        'ADMIN.PRODUCT_EDITOR.' + (publish ? 'PUBLISH_SUCCESS' : 'DRAFT_SUCCESS'),
      );
      this.form.enable();
      this.saving.set(false);
      if (!this.routeId())
        await this.router.navigate(['/admin/products', product.id], { replaceUrl: true });
    } catch (error) {
      this.errorKey.set(error instanceof ProductError ? error.key : 'SAVE_ERROR');
    } finally {
      this.form.enable();
      this.saving.set(false);
    }
  }
  protected label(value: LocalizedText): string {
    return value[this.language.language()] || value.en;
  }
  protected errorMessage(): string {
    const error = this.state.error();
    return error instanceof ProductError ? error.key : 'LOAD_ERROR';
  }
  canLeave(): boolean | Promise<boolean> {
    if (this.saving() || this.uploading() || this.savingColor()) return false;
    return !this.form.dirty || this.dialogs.leave();
  }
}

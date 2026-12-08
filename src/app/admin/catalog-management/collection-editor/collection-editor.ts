import { ImageUpload } from '../../shared/components/image-upload/image-upload';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { RouterLink } from '@angular/router';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { AdminCollection } from '../catalog-management.model';
import { CatalogError, CatalogManagementService } from '../catalog-management.service';

@Component({
  selector: 'app-collection-editor',
  imports: [ReactiveFormsModule, TranslatePipe, RouterLink, FormFields, ImageUpload],
  templateUrl: './collection-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionEditor {
  readonly collection = input<AdminCollection | null>(null);
  readonly saved = output<void>();
  readonly busy = output<boolean>();
  private readonly service = inject(CatalogManagementService);
  private readonly fb = inject(FormBuilder);
  private readonly newId = crypto.randomUUID();
  private readonly formFields = viewChild(FormFields);
  protected readonly saving = signal(false);
  protected readonly uploading = signal(false);
  protected uploadBusy(value: boolean): void {
    this.uploading.set(value);
    this.busy.emit(value || this.saving());
  }
  protected readonly error = signal('');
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
    imageUrl: ['', [Validators.maxLength(2048), Validators.pattern(/^https:\/\/\S+$/)]],
    altEn: ['', Validators.maxLength(300)],
    altAr: ['', Validators.maxLength(300)],
    published: [false],
  });
  protected readonly fields = computed<readonly FormField[]>(() => [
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
      readOnly: !!this.collection(),
      hintKey: this.collection() ? 'ADMIN.CATALOG.ROUTE_PRESERVED' : 'ADMIN.CATALOG.SLUG_HINT',
      maxLength: 160,
    },
    {
      kind: 'textarea',
      id: 'collection-description-en',
      labelKey: 'ADMIN.CATALOG.DESCRIPTION_EN',
      control: this.form.controls.descriptionEn,
      direction: 'ltr',
      optional: true,
      maxLength: 10000,
    },
    {
      kind: 'textarea',
      id: 'collection-description-ar',
      labelKey: 'ADMIN.CATALOG.DESCRIPTION_AR',
      control: this.form.controls.descriptionAr,
      direction: 'rtl',
      optional: true,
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
    {
      kind: 'input',
      id: 'collection-alt-en',
      labelKey: 'ADMIN.CATALOG.ALT_EN',
      control: this.form.controls.altEn,
      direction: 'ltr',
      optional: true,
      maxLength: 300,
    },
    {
      kind: 'input',
      id: 'collection-alt-ar',
      labelKey: 'ADMIN.CATALOG.ALT_AR',
      control: this.form.controls.altAr,
      direction: 'rtl',
      optional: true,
      maxLength: 300,
    },
    {
      kind: 'checkbox',
      id: 'collection-published',
      labelKey: 'ADMIN.CATALOG.PUBLISHED',
      control: this.form.controls.published,
      hintKey: 'ADMIN.CATALOG.PUBLISH_HINT',
      fullWidth: true,
    },
  ]);
  constructor() {
    effect(() => {
      const c = this.collection();
      this.form.reset({
        nameEn: c?.name.en ?? '',
        nameAr: c?.name.ar ?? '',
        slug: c?.slug ?? '',
        descriptionEn: c?.description.en ?? '',
        descriptionAr: c?.description.ar ?? '',
        eyebrowEn: c?.eyebrow.en ?? '',
        eyebrowAr: c?.eyebrow.ar ?? '',
        imageUrl: c?.imageUrl ?? '',
        altEn: c?.imageAlt.en ?? '',
        altAr: c?.imageAlt.ar ?? '',
        published: c?.published ?? false,
      });
    });
  }
  protected async save(): Promise<void> {
    if (this.saving() || this.uploading()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.formFields()?.focusInvalid();
      return;
    }
    this.saving.set(true);
    this.busy.emit(true);
    this.error.set('');
    this.form.disable();
    try {
      const c = this.collection();
      const value = this.form.getRawValue();
      await this.service.saveCollection(c?.id ?? this.newId, c?.version ?? null, {
        slug: value.slug,
        name: { en: value.nameEn.trim(), ar: value.nameAr.trim() },
        description: { en: value.descriptionEn.trim(), ar: value.descriptionAr.trim() },
        eyebrow: { en: value.eyebrowEn.trim(), ar: value.eyebrowAr.trim() },
        imageUrl: value.imageUrl.trim(),
        imageAlt: { en: value.altEn.trim(), ar: value.altAr.trim() },
        published: value.published,
      });
      this.saved.emit();
    } catch (error) {
      this.error.set(
        'ADMIN.CATALOG.' + (error instanceof CatalogError ? error.key : 'REQUEST_ERROR'),
      );
    } finally {
      this.form.enable();
      this.saving.set(false);
      this.busy.emit(false);
    }
  }
}

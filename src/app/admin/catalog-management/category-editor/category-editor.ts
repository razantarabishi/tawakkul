import { ImageUpload } from '../../shared/components/image-upload/image-upload';
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';
import { AdminCategory } from '../catalog-management.model';
import { CatalogError, CatalogManagementService } from '../catalog-management.service';

@Component({
  selector: 'app-category-editor',
  imports: [ReactiveFormsModule, TranslatePipe, FormFields, ImageUpload],
  templateUrl: './category-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CategoryEditor {
  readonly category = input<AdminCategory | null>(null);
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
    name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(200)]],
    slug: [
      '',
      [
        Validators.required,
        Validators.pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/),
        Validators.maxLength(160),
      ],
    ],
    description: ['', Validators.maxLength(10000)],
    imageUrl: ['', [Validators.maxLength(2048), Validators.pattern(/^https:\/\/\S+$/)]],
    active: [true],
  });
  protected readonly fields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'category-name',
      labelKey: 'ADMIN.CATALOG.NAME',
      control: this.form.controls.name,
      maxLength: 200,
    },
    {
      kind: 'input',
      id: 'category-slug',
      labelKey: 'ADMIN.CATALOG.SLUG',
      control: this.form.controls.slug,
      direction: 'ltr',
      hintKey: 'ADMIN.CATALOG.SLUG_HINT',
      maxLength: 160,
    },
    {
      kind: 'textarea',
      id: 'category-description',
      labelKey: 'ADMIN.CATALOG.DESCRIPTION',
      control: this.form.controls.description,
      optional: true,
      fullWidth: true,
      maxLength: 10000,
    },
    {
      kind: 'checkbox',
      id: 'category-active',
      labelKey: 'ADMIN.CATALOG.VISIBLE',
      control: this.form.controls.active,
      hintKey: 'ADMIN.CATALOG.CATEGORY_VISIBILITY_HINT',
      fullWidth: true,
    },
  ];
  constructor() {
    effect(() => {
      const c = this.category();
      this.form.reset({
        name: c?.name ?? '',
        slug: c?.slug ?? '',
        description: c?.description ?? '',
        imageUrl: c?.imageUrl ?? '',
        active: c?.active ?? true,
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
      const c = this.category();
      const value = this.form.getRawValue();
      await this.service.saveCategory(c?.id ?? this.newId, c?.version ?? null, {
        ...value,
        name: value.name.trim(),
        description: value.description.trim(),
        imageUrl: value.imageUrl.trim(),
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

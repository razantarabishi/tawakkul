import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Dialog } from 'primeng/dialog';
import { DOCUMENT } from '@angular/common';
import { LanguageService } from '../../shared/services/language.service';
import { NotificationService } from '../../shared/services/notification.service';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { ImagePlaceholder } from '../../shared/components/image-placeholder/image-placeholder';
import { AdminCategory, AdminCollection, CatalogText } from './catalog-management.model';
import { CatalogError, CatalogManagementService } from './catalog-management.service';
import { CategoryEditor } from './category-editor/category-editor';
import { CollectionEditor } from './collection-editor/collection-editor';

@Component({
  selector: 'app-catalog-management',
  imports: [
    TranslatePipe,
    RouterLink,
    ReactiveFormsModule,
    Dialog,
    FormFields,
    ImagePlaceholder,
    CategoryEditor,
    CollectionEditor,
  ],
  providers: [CatalogManagementService],
  templateUrl: './catalog-management.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogManagement {
  protected readonly language = inject(LanguageService);
  private readonly service = inject(CatalogManagementService);
  private readonly notifications = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private editorTrigger: HTMLElement | null = null;
  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  protected readonly tab = computed(() =>
    this.params().get('tab') === 'collections' ? 'collections' : 'categories',
  );
  protected readonly content = resource({
    loader: ({ abortSignal }) => this.service.load(abortSignal),
  });
  protected readonly data = computed(() => (this.content.hasValue() ? this.content.value() : null));
  protected readonly search = new FormControl('', { nonNullable: true });
  private readonly searchValue = toSignal(this.search.valueChanges, { initialValue: '' });
  protected readonly status = new FormControl('all', { nonNullable: true });
  private readonly statusValue = toSignal(this.status.valueChanges, { initialValue: 'all' });
  protected readonly filterFields: readonly FormField[] = [
    {
      kind: 'input',
      type: 'search',
      id: 'collection-search',
      labelKey: 'ADMIN.CATALOG.SEARCH',
      control: this.search,
      maxLength: 120,
    },
    {
      kind: 'select',
      id: 'collection-status',
      labelKey: 'ADMIN.CATALOG.STATUS',
      control: this.status,
      options: [
        { value: 'all', label: 'ADMIN.CATALOG.ALL' },
        { value: 'published', label: 'ADMIN.CATALOG.PUBLISHED' },
        { value: 'draft', label: 'ADMIN.CATALOG.DRAFT' },
      ],
    },
  ];
  protected readonly collections = computed(() => {
    const query = this.searchValue().trim().toLocaleLowerCase(this.language.language());
    const status = this.statusValue();
    return (this.data()?.collections ?? []).filter(
      (c) =>
        (status === 'all' || c.published === (status === 'published')) &&
        (!query ||
          [c.name.en, c.name.ar, c.slug].some((value) =>
            value.toLocaleLowerCase(this.language.language()).includes(query),
          )),
    );
  });
  protected readonly pending = signal(false);
  protected readonly dialogBusy = signal(false);
  protected readonly editor = signal<'category' | 'collection' | null>(null);
  protected readonly editorTitle = signal('ADMIN.CATALOG.ADD_CATEGORY');
  protected readonly editingCategory = signal<AdminCategory | null>(null);
  protected readonly editingCollection = signal<AdminCollection | null>(null);
  protected readonly loadError = computed(() => this.errorKey(this.content.error()));
  protected label(value: CatalogText): string {
    return value[this.language.language()] || value.en;
  }
  protected editCategory(category: AdminCategory | null): void {
    this.captureEditorTrigger();
    this.editorTitle.set(category ? 'ADMIN.CATALOG.EDIT_CATEGORY' : 'ADMIN.CATALOG.ADD_CATEGORY');
    this.editingCategory.set(category);
    this.editor.set('category');
  }
  protected editCollection(collection: AdminCollection | null): void {
    this.captureEditorTrigger();
    this.editorTitle.set(
      collection ? 'ADMIN.CATALOG.EDIT_COLLECTION' : 'ADMIN.CATALOG.CREATE_COLLECTION',
    );
    this.editingCollection.set(collection);
    this.editor.set('collection');
  }
  protected closeEditor(): void {
    if (!this.dialogBusy()) this.editor.set(null);
  }
  protected restoreEditorFocus(): void {
    if (this.editorTrigger?.isConnected && !this.editorTrigger.matches(':disabled')) {
      this.editorTrigger.focus({ preventScroll: true });
    } else {
      this.document.getElementById('catalog-title')?.focus({ preventScroll: true });
    }
    this.editorTrigger = null;
  }
  private captureEditorTrigger(): void {
    const active = this.document.activeElement;
    this.editorTrigger = active instanceof HTMLElement ? active : null;
  }
  protected saved(): void {
    this.editor.set(null);
    this.content.reload();
    this.notifications.success('ADMIN.CATALOG.SAVED');
  }
  protected async toggleVisibility(category: AdminCategory): Promise<void> {
    await this.mutate(() =>
      this.service.saveCategory(category.id, category.version, {
        name: category.name,
        slug: category.slug,
        description: category.description,
        imageUrl: category.imageUrl ?? '',
        active: !category.active,
      }),
    );
  }
  protected async move(category: AdminCategory, direction: -1 | 1): Promise<void> {
    if (this.pending() || this.content.isLoading()) return;
    const snapshot = this.data();
    if (!snapshot) return;
    const categories = snapshot.categories;
    const index = categories.findIndex((c) => c.id === category.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= categories.length) return;
    const reordered = [...categories];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    this.pending.set(true);
    this.content.set({ ...snapshot, categories: reordered });
    try {
      const updated = await this.service.reorder(
        reordered.map((c) => c.id),
        categories.map((c) => ({ id: c.id, version: c.version })),
      );
      this.content.set(updated);
    } catch (error) {
      this.content.set(snapshot);
      this.notifications.error(this.errorKey(error));
    } finally {
      this.pending.set(false);
    }
  }
  private async mutate(action: () => Promise<void>): Promise<void> {
    if (this.pending() || this.content.isLoading()) return;
    this.pending.set(true);
    try {
      await action();
      this.content.reload();
      this.notifications.success('ADMIN.CATALOG.SAVED');
    } catch (error) {
      this.notifications.error(this.errorKey(error));
    } finally {
      this.pending.set(false);
    }
  }
  private errorKey(error: unknown): string {
    return 'ADMIN.CATALOG.' + (error instanceof CatalogError ? error.key : 'REQUEST_ERROR');
  }
}

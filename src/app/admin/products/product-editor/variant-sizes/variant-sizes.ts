import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Popover } from 'primeng/popover';
import { FormFields } from '../../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../../shared/components/form-fields/form-field';
import { ColorGroup, NO_SIZE, SizeGroup } from '../variant-form';

/** Size checklist with a quantity per size for one colour, shown as chips in its row. */
@Component({
  selector: 'app-variant-sizes',
  imports: [TranslatePipe, Popover, FormFields],
  templateUrl: './variant-sizes.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VariantSizes {
  readonly group = input.required<ColorGroup>();
  /** Size labels by size id. */
  readonly labels = input.required<ReadonlyMap<string, string>>();
  readonly disabled = input(false);
  private readonly document = inject(DOCUMENT);
  protected readonly open = signal(false);
  private readonly fieldCache = computed(() => {
    this.labels();
    return new WeakMap<SizeGroup, { selected: FormField[]; stock: FormField[] }>();
  });

  protected label(size: SizeGroup): string {
    const id = size.controls.sizeId.value;
    return id === NO_SIZE ? 'ADMIN.PRODUCT_EDITOR.ONE_SIZE' : (this.labels().get(id) ?? '');
  }
  protected selectedSizes(): SizeGroup[] {
    return this.group().controls.sizes.controls.filter((size) => size.controls.selected.value);
  }
  /** Counted units of the selected sizes of this colour. */
  protected total(): number {
    return this.selectedSizes().reduce((sum, size) => sum + (size.controls.stock.value ?? 0), 0);
  }
  protected invalid(): boolean {
    const sizes = this.group().controls.sizes;
    return sizes.touched && (sizes.invalid || !this.selectedSizes().length);
  }
  protected fields(size: SizeGroup, key: 'selected' | 'stock'): readonly FormField[] {
    const cache = this.fieldCache();
    let fields = cache.get(size);
    if (!fields) {
      const id = this.group().controls.key.value + '-' + (size.controls.sizeId.value || 'one');
      fields = {
        selected: [
          {
            kind: 'checkbox',
            id: 'variant-size-' + id,
            labelKey: this.label(size),
            control: size.controls.selected,
          },
        ],
        stock: [
          {
            kind: 'number',
            id: 'variant-stock-' + id,
            labelKey: 'ADMIN.PRODUCT_EDITOR.QUANTITY',
            control: size.controls.stock,
            min: size.controls.reserved.value,
            max: 1000000000,
            step: 1,
            direction: 'ltr',
            hideLabel: true,
            errorKey: 'ADMIN.PRODUCT_EDITOR.STOCK_INVALID',
          },
        ],
      };
      cache.set(size, fields);
    }
    return fields[key];
  }
  protected closed(trigger: HTMLElement): void {
    this.open.set(false);
    this.group().controls.sizes.markAsTouched();
    // Return focus only when it was inside the closed panel (Escape), not after a click elsewhere.
    const active = this.document.activeElement;
    if (!active || active === this.document.body) trigger.focus({ preventScroll: true });
  }
}

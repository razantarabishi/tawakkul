import { FormArray, FormControl, FormGroup, ValidatorFn, Validators } from '@angular/forms';
import { ProductOption, ProductVariant } from '../product.model';

/** Size entry for variants without a size (one-size items). */
export const NO_SIZE = '';
const MAX_STOCK = 1000000000;

/** Every selected size needs a whole quantity: it alone decides whether the size can be sold. */
function stockValidators(reserved: number): ValidatorFn[] {
  return [
    Validators.required,
    Validators.min(reserved),
    Validators.max(MAX_STOCK),
    Validators.pattern(/^\d+$/),
  ];
}

/**
 * One size of a colour. Each selected size is saved as its own colour/size variant
 * with its own stock balance. A size saved before quantities existed loads empty and
 * must be counted before the product can be saved.
 */
export function sizeGroup(sizeId: string, variant?: ProductVariant, selected = false) {
  const reserved = variant?.reserved ?? 0;
  const group = new FormGroup({
    variantId: new FormControl(variant?.id ?? crypto.randomUUID(), { nonNullable: true }),
    sizeId: new FormControl(sizeId, { nonNullable: true }),
    existing: new FormControl(!!variant, { nonNullable: true }),
    sku: new FormControl(variant?.sku ?? '', { nonNullable: true }),
    price: new FormControl<number | null>(variant?.price ?? null),
    inStock: new FormControl(variant?.inStock ?? false, { nonNullable: true }),
    reserved: new FormControl(reserved, { nonNullable: true }),
    stockVersion: new FormControl(variant?.stockVersion ?? '0', { nonNullable: true }),
    selected: new FormControl(selected, { nonNullable: true }),
    stock: new FormControl<number | null>(variant ? variant.stock : 0, stockValidators(reserved)),
  });
  syncSize(group);
  group.controls.selected.valueChanges.subscribe(() => syncSize(group));
  return group;
}
export type SizeGroup = ReturnType<typeof sizeGroup>;

/** Only selected sizes take a quantity; an unselected size is not validated or saved. */
export function syncSize(size: SizeGroup): void {
  if (size.controls.selected.value) size.controls.stock.enable({ emitEvent: false });
  else size.controls.stock.disable({ emitEvent: false });
}

export function colorGroup(
  colorId: string,
  sizes: readonly SizeGroup[],
  value?: { sku: string; price: number | null; enabled: boolean },
) {
  return new FormGroup({
    key: new FormControl(crypto.randomUUID(), { nonNullable: true }),
    sku: new FormControl(value?.sku ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(90)],
    }),
    colorId: new FormControl(colorId, { nonNullable: true }),
    price: new FormControl<number | null>(value?.price ?? null, [
      Validators.required,
      Validators.min(0),
      Validators.max(9999999999.99),
    ]),
    enabled: new FormControl(value?.enabled ?? true, { nonNullable: true }),
    sizes: new FormArray<SizeGroup>([...sizes]),
  });
}
export type ColorGroup = ReturnType<typeof colorGroup>;

/** Sizes offered for a colour: every active size plus any inactive size it already uses. */
function sizeIds(sizes: readonly ProductOption[], used: readonly string[]): string[] {
  return [
    ...sizes.filter((size) => size.active || used.includes(size.id)).map((size) => size.id),
    NO_SIZE,
  ];
}

export function newColorGroup(sizes: readonly ProductOption[]): ColorGroup {
  return colorGroup(
    NO_SIZE,
    sizeIds(sizes, []).map((id) => sizeGroup(id)),
  );
}

/** Groups saved colour/size variants into one row per colour, in saved order. */
export function groupVariants(
  variants: readonly ProductVariant[],
  sizes: readonly ProductOption[],
): ColorGroup[] {
  const colors = new Map<string, ProductVariant[]>();
  for (const variant of variants) {
    const key = variant.colorId ?? '';
    colors.set(key, [...(colors.get(key) ?? []), variant]);
  }
  return [...colors].map(([colorId, items]) => {
    const enabled = items.some((variant) => variant.enabled);
    const bySize = new Map(items.map((variant) => [variant.sizeId ?? NO_SIZE, variant]));
    const entries = sizeIds(sizes, [...bySize.keys()]).map((id) => {
      const variant = bySize.get(id);
      return sizeGroup(id, variant, !!variant && (variant.enabled || !enabled));
    });
    const first = items.find((variant) => variant.enabled) ?? items[0];
    return colorGroup(colorId, entries, {
      sku: baseSku(items, sizes),
      price: first?.price ?? null,
      enabled,
    });
  });
}

function skuPart(label: string): string {
  return label
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Variant SKU of a colour SKU and size, e.g. willa-lynn-black + XS = willa-lynn-black-xs. */
export function variantSku(base: string, sizeLabel: string): string {
  const part = skuPart(sizeLabel);
  const root = base.trim();
  if (!part) return root;
  return root + '-' + (/[a-z]/.test(root) ? part.toLowerCase() : part.toUpperCase());
}

/** The colour SKU shared by its size SKUs, or the first SKU when they do not follow one. */
function baseSku(variants: readonly ProductVariant[], sizes: readonly ProductOption[]): string {
  for (const variant of variants) {
    const label = sizes.find((size) => size.id === variant.sizeId)?.label ?? '';
    const part = skuPart(label).toLowerCase();
    if (part && variant.sku.toLowerCase().endsWith('-' + part))
      return variant.sku.slice(0, -(part.length + 1));
  }
  return variants[0]?.sku ?? '';
}

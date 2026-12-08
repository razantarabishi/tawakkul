export interface InventoryText {
  readonly en: string;
  readonly ar: string;
}
export interface InventoryRow {
  readonly id: string;
  readonly productId: string | null;
  readonly name: InventoryText;
  readonly imageUrl: string | null;
  readonly sku: string;
  readonly color: string;
  readonly size: string;
  readonly currency: string;
  readonly physical: number | null;
  readonly reserved: number | null;
  readonly available: number | null;
  readonly threshold: number | null;
  readonly cost: number | null;
  readonly version: string;
  readonly status: string;
  readonly active: boolean;
  readonly updatedAt: string | null;
  readonly previous: number | null;
  readonly delta: number | null;
  readonly previousReserved: number | null;
  readonly previousThreshold: number | null;
  readonly previousCost: number | null;
  readonly reason: string;
  readonly note: string;
  readonly staff: string;
}
export interface InventoryQuery {
  readonly view: string;
  readonly search: string;
  readonly stock: string;
  readonly product: string;
  readonly staff: string;
  readonly direction: string;
  readonly page: number;
  readonly size: number;
  readonly sort: string;
  readonly ascending: boolean;
}
export interface InventoryData {
  readonly items: InventoryRow[];
  readonly total: number;
  readonly products: readonly { readonly id: string; readonly name: InventoryText }[];
  readonly staff: readonly { readonly id: string; readonly label: string }[];
  readonly summary: {
    readonly physical: number;
    readonly reserved: number;
    readonly available: number;
    readonly low: number;
    readonly out: number;
    readonly uncounted: number;
    readonly missingCosts: number;
    readonly values: readonly { readonly currency: string; readonly amount: number }[];
  };
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid inventory response');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid inventory text');
  return value;
}
function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error('Invalid inventory number');
  return value;
}
function nullable(value: unknown): number | null {
  return value == null ? null : number(value);
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid inventory list');
  return value;
}
function localized(value: unknown): InventoryText {
  const row = object(value);
  return { en: text(row['en'] ?? ''), ar: text(row['ar'] ?? '') };
}
export function parseInventory(value: unknown): InventoryData {
  const data = object(value),
    s = object(data['summary']);
  return {
    total: number(data['total']),
    items: list(data['items']).map((value) => {
      const r = object(value);
      const imageUrl = r['imageUrl'] == null ? null : text(r['imageUrl']);
      if (imageUrl && new URL(imageUrl).protocol !== 'https:')
        throw new Error('Invalid inventory image');
      return {
        id: text(r['id']),
        productId: r['productId'] == null ? null : text(r['productId']),
        name: localized(r['name']),
        imageUrl,
        sku: text(r['sku']),
        color: text(r['color']),
        size: text(r['size']),
        currency: text(r['currency']),
        physical: nullable(r['physical']),
        reserved: nullable(r['reserved']),
        available: nullable(r['available']),
        threshold: nullable(r['threshold']),
        cost: nullable(r['cost']),
        version: text(r['version'] ?? ''),
        status: text(r['status'] ?? ''),
        active: r['active'] === true,
        updatedAt: r['updatedAt'] == null ? null : text(r['updatedAt']),
        previous: nullable(r['previous']),
        delta: nullable(r['delta']),
        previousReserved: nullable(r['previousReserved']),
        previousThreshold: nullable(r['previousThreshold']),
        previousCost: nullable(r['previousCost']),
        reason: text(r['reason'] ?? ''),
        note: text(r['note'] ?? ''),
        staff: text(r['staff'] ?? ''),
      };
    }),
    products: list(data['products']).map((value) => {
      const r = object(value);
      return { id: text(r['id']), name: localized(r['name']) };
    }),
    staff: list(data['staff']).map((value) => {
      const r = object(value);
      return { id: text(r['id']), label: text(r['label']) };
    }),
    summary: {
      physical: number(s['physical']),
      reserved: number(s['reserved']),
      available: number(s['available']),
      low: number(s['low']),
      out: number(s['out']),
      uncounted: number(s['uncounted']),
      missingCosts: number(s['missingCosts']),
      values: list(s['values']).map((value) => {
        const r = object(value);
        return { currency: text(r['currency']), amount: number(r['amount']) };
      }),
    },
  };
}

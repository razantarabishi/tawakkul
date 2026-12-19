import {
  array,
  bool,
  number,
  option,
  parseCatalogProduct,
  record,
  text,
  url,
} from '../catalog/catalog';
import { MEASUREMENTS, Measurements, Tailoring } from '../../shared/models/tailoring';
import type { BagLine } from './cart-state';

/** Saved bag of one guest/account session on this device. */
export interface StoredBag {
  readonly owner: string | null;
  readonly lines: readonly BagLine[];
}

const STORAGE_KEY = 'tawakkul.bag';

/**
 * Keeps the bag across page reloads. Only the current guest/account bag is kept:
 * signing out empties it, which also removes it here. Prices and stock are
 * checked again by the server at checkout.
 */
export function readBag(storage: Storage | undefined): StoredBag | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = record(JSON.parse(raw));
    const owner = data['owner'] === null ? null : text(data['owner']);
    const lines = array(data['lines']).map(parseLine);
    return { owner, lines: lines.slice(0, 50) };
  } catch {
    // Unreadable or outdated data is dropped rather than shown.
    storage?.removeItem(STORAGE_KEY);
    return null;
  }
}

export function writeBag(storage: Storage | undefined, bag: StoredBag): void {
  try {
    if (!bag.lines.length) {
      storage?.removeItem(STORAGE_KEY);
      return;
    }
    storage?.setItem(
      STORAGE_KEY,
      JSON.stringify({ owner: bag.owner, lines: bag.lines.map(serializeLine) }),
    );
  } catch {
    // Storage full or blocked: the bag still works for this visit.
  }
}

function serializeLine(line: BagLine): unknown {
  const p = line.product;
  return {
    id: line.id,
    imageUrl: line.imageUrl,
    quantity: line.quantity,
    tailoring: line.tailoring,
    // Same field names the catalog API uses, so parseCatalogProduct reads it back.
    product: {
      id: p.id,
      slug: p.slug,
      badge: p.badge,
      is_new_arrival: p.isNewArrival,
      name: p.name,
      description: p.description,
      price: p.price,
      currency: p.currency,
      price_varies: p.priceVaries,
      image_url: p.imageUrl,
      colors: p.colors,
      sizes: p.sizes,
      available: p.available,
    },
    variant: {
      id: line.variant.id,
      color: line.variant.color,
      size: line.variant.size,
      price: line.variant.price,
      in_stock: line.variant.inStock,
    },
  };
}

function parseLine(value: unknown): BagLine {
  const row = record(value);
  const variant = record(row['variant']);
  const quantity = number(row['quantity']);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99)
    throw new Error('Invalid bag quantity.');
  return {
    id: text(row['id']),
    product: parseCatalogProduct(row['product']),
    variant: {
      id: text(variant['id']),
      color: variant['color'] === null ? null : option(variant['color']),
      size: variant['size'] === null ? null : option(variant['size']),
      price: number(variant['price']),
      inStock: bool(variant['in_stock']),
    },
    imageUrl: url(row['imageUrl']),
    quantity,
    tailoring: row['tailoring'] === null ? null : parseTailoring(row['tailoring']),
  };
}

function parseTailoring(value: unknown): Tailoring {
  const row = record(value);
  const source = record(row['values']);
  const notes = text(row['notes']);
  if (notes.length > 1000) throw new Error('Invalid tailoring notes.');
  const values: Partial<Measurements> = {};
  for (const { key, min, max } of MEASUREMENTS) {
    const measurement = number(source[key]);
    if (measurement < min || measurement > max) throw new Error('Invalid measurement.');
    values[key] = measurement;
  }
  if (!isComplete(values)) throw new Error('Missing measurement.');
  return { values, notes };
}

function isComplete(value: Partial<Measurements>): value is Measurements {
  return MEASUREMENTS.every(({ key }) => typeof value[key] === 'number');
}

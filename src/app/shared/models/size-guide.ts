export interface GuideText {
  en: string;
  ar: string;
}
export interface GuideColumn {
  id: string;
  title: GuideText;
}
export interface GuideRow {
  id: string;
  label: string;
  values: (number | null)[];
}
export interface GuideContent {
  title: GuideText;
  instructions: GuideText;
  unit: 'cm' | 'in';
  basis: 'body' | 'garment';
  image: string;
  columns: GuideColumn[];
  rows: GuideRow[];
}
export interface SizeGuide {
  id: string;
  content: GuideContent;
  published: boolean;
  version: string;
  categories: string[];
  products: string[];
}
export interface GuideOption {
  id: string;
  label: string;
}
export interface GuideAdminState {
  guides: SizeGuide[];
  categories: GuideOption[];
  products: GuideOption[];
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('INVALID');
  return value;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('INVALID');
  return value;
}
function copy(value: unknown): GuideText {
  const row = object(value);
  return { en: text(row['en']), ar: text(row['ar']) };
}
export function parseGuide(value: unknown): SizeGuide {
  const row = object(value);
  const content = object(row['content']);
  const unit = content['unit'];
  const basis = content['basis'];
  if (
    (unit !== 'cm' && unit !== 'in') ||
    (basis !== 'body' && basis !== 'garment') ||
    typeof row['published'] !== 'boolean'
  )
    throw new Error('INVALID');
  const image = text(content['image']);
  if (image && new URL(image).protocol !== 'https:') throw new Error('INVALID');
  const columns = list(content['columns']).map((value) => {
    const column = object(value);
    return { id: text(column['id']), title: copy(column['title']) };
  });
  return {
    id: text(row['id']),
    published: row['published'],
    version: text(row['version']),
    categories: list(row['categories'] ?? []).map(text),
    products: list(row['products'] ?? []).map(text),
    content: {
      title: copy(content['title']),
      instructions: copy(content['instructions']),
      unit,
      basis,
      image,
      columns,
      rows: list(content['rows']).map((value) => {
        const item = object(value);
        const values = list(item['values']).map((value) => {
          if (value === null) return null;
          if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
            throw new Error('INVALID');
          return value;
        });
        if (values.length !== columns.length) throw new Error('INVALID');
        return { id: text(item['id']), label: text(item['label']), values };
      }),
    },
  };
}
export function parseGuideAdmin(value: unknown): GuideAdminState {
  const row = object(value);
  const options = (value: unknown) =>
    list(value).map((value) => {
      const option = object(value);
      return { id: text(option['id']), label: text(option['label']) };
    });
  return {
    guides: list(row['guides']).map(parseGuide),
    categories: options(row['categories']),
    products: options(row['products']),
  };
}

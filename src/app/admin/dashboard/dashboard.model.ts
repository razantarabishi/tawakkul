export interface DashboardTable {
  readonly name: string;
  readonly group: string;
  readonly total: number;
  readonly enabled: number | null;
}
export interface DashboardSnapshot {
  readonly generatedAt: string;
  readonly summary: {
    readonly products: number;
    readonly publishedProducts: number;
    readonly variants: number;
    readonly availableVariants: number;
    readonly activeCategories: number;
    readonly messages: number;
  };
  readonly activity: readonly {
    readonly day: string;
    readonly products: number;
    readonly messages: number;
    readonly previousProducts: number;
    readonly previousMessages: number;
  }[];
  readonly categories: readonly {
    readonly id: string;
    readonly name: { readonly en: string; readonly ar: string };
    readonly count: number;
  }[];
  readonly tables: readonly DashboardTable[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new Error('Invalid dashboard response.');
  return value;
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid dashboard count.');
  return value;
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid dashboard text.');
  return value;
}
function date(value: unknown): string {
  const result = text(value);
  if (Number.isNaN(Date.parse(result))) throw new Error('Invalid dashboard date.');
  return result;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid dashboard list.');
  return value;
}
export function parseDashboard(value: unknown): DashboardSnapshot {
  const data = object(value);
  const summary = object(data['summary']);
  return {
    generatedAt: date(data['generatedAt']),
    summary: {
      products: count(summary['products']),
      publishedProducts: count(summary['publishedProducts']),
      variants: count(summary['variants']),
      availableVariants: count(summary['availableVariants']),
      activeCategories: count(summary['activeCategories']),
      messages: count(summary['messages']),
    },
    activity: list(data['activity']).map((value) => {
      const point = object(value);
      return {
        day: date(point['day']),
        products: count(point['products']),
        messages: count(point['messages']),
        previousProducts: count(point['previousProducts']),
        previousMessages: count(point['previousMessages']),
      };
    }),
    categories: list(data['categories']).map((value) => {
      const category = object(value);
      const name = object(category['name']);
      return {
        id: text(category['id']),
        name: { en: text(name['en']), ar: text(name['ar']) },
        count: count(category['count']),
      };
    }),
    tables: list(data['tables']).map((value) => {
      const table = object(value);
      const group = text(table['group']);
      if (!['CATALOG', 'CONTENT', 'CONTACT', 'ACCESS'].includes(group))
        throw new Error('Invalid dashboard group.');
      return {
        name: text(table['name']),
        group,
        total: count(table['total']),
        enabled: table['enabled'] === null ? null : count(table['enabled']),
      };
    }),
  };
}

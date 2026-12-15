import { CatalogCategory } from './catalog';

export function categoryTrail(
  category: CatalogCategory,
  categories: readonly CatalogCategory[],
): readonly CatalogCategory[] {
  const trail: CatalogCategory[] = [];
  let current: CatalogCategory | undefined = category;
  while (current) {
    if (trail.some((item) => item.id === current?.id)) return [];
    trail.unshift(current);
    if (current.parentId === null) return trail;
    const parentId: string = current.parentId;
    current = categories.find((item) => item.id === parentId);
  }
  return [];
}

export function categoryRoute(
  category: CatalogCategory,
  categories: readonly CatalogCategory[],
): string {
  const trail = categoryTrail(category, categories);
  const segments = trail.map((item, index) => {
    const parent = trail[index - 1];
    const prefix = parent ? parent.slug + '-' : '';
    return prefix && item.slug.startsWith(prefix) ? item.slug.slice(prefix.length) : item.slug;
  });
  return '/shop/' + segments.join('/');
}

export function categoryScope(
  category: CatalogCategory,
  categories: readonly CatalogCategory[],
): readonly string[] {
  const ids = new Set([category.id]);
  for (const id of ids) {
    for (const child of categories) {
      if (child.parentId === id) ids.add(child.id);
    }
  }
  return [...ids];
}

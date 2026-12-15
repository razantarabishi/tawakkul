export const CARE_PAGES = [
  { key: 'faq', route: '/faq', label: 'COMMON.FAQ' },
  { key: 'shipping', route: '/shipping-returns', label: 'COMMON.SHIPPING_AND_RETURNS' },
  { key: 'privacy', route: '/privacy', label: 'FOOTER.PRIVACY_POLICY' },
  { key: 'terms', route: '/terms', label: 'FOOTER.TERMS_AND_CONDITIONS' },
  { key: 'about', route: '/about', label: 'COMMON.ABOUT' },
] as const;
export type CarePageKey = (typeof CARE_PAGES)[number]['key'];
export interface CareText {
  readonly en: string;
  readonly ar: string;
}
export interface CareEntry {
  readonly id: string;
  readonly group: CareText;
  readonly title: CareText;
  readonly body: CareText;
}
export interface CareContent {
  readonly eyebrow: CareText;
  readonly intro: CareText;
  readonly entries: readonly CareEntry[];
}
export interface CareDocument {
  readonly content: CareContent;
  readonly published: boolean;
  readonly version: string;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid customer care content');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid customer care text');
  return value;
}
function copy(value: unknown): CareText {
  const row = object(value);
  return { en: text(row['en']), ar: text(row['ar']) };
}
export function parseCareDocument(value: unknown): CareDocument {
  const row = object(value);
  const content = object(row['content']);
  if (!Array.isArray(content['entries']) || typeof row['is_published'] !== 'boolean')
    throw new Error('Invalid customer care document');
  return {
    version: text(row['updated_at']),
    published: row['is_published'],
    content: {
      eyebrow: copy(content['eyebrow']),
      intro: copy(content['intro']),
      entries: content['entries'].map((value: unknown) => {
        const entry = object(value);
        return {
          id: text(entry['id']),
          group: copy(entry['group']),
          title: copy(entry['title']),
          body: copy(entry['body']),
        };
      }),
    },
  };
}

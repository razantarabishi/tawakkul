export interface StoryImage {
  readonly url: string | null;
  readonly alt: string;
}

export interface StorySection {
  readonly key: string;
  readonly sortOrder: number;
  readonly layout: 'vision' | 'image-text' | 'text-image' | 'gallery';
  readonly label: string;
  readonly titleLines: readonly string[];
  readonly body: string | null;
  readonly note: string | null;
  readonly images: readonly StoryImage[];
  readonly ctaLabel: string | null;
  readonly ctaRoute: string | null;
}

export interface StoryContent {
  readonly titleLines: readonly string[];
  readonly closingLines: readonly string[];
  readonly hero: StoryImage;
  readonly sections: readonly StorySection[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTextLines(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((line: unknown) => typeof line === 'string');
}

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function imageUrl(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function parseImage(value: unknown): StoryImage {
  if (!isRecord(value) || !imageUrl(value['url']) || typeof value['alt'] !== 'string') {
    throw new Error('Invalid story image.');
  }
  return { url: value['url'], alt: value['alt'] };
}

function parseSection(value: unknown): StorySection {
  if (!isRecord(value)) throw new Error('Invalid story section.');
  const layout = value['layout'];
  const key = value['section_key'];
  const sortOrder = value['sort_order'];
  const label = value['label'];
  const titleLines = value['title_lines'];
  const body = value['body'];
  const note = value['note'];
  const images: unknown = value['images'];
  const ctaLabel = value['cta_label'];
  const ctaRoute = value['cta_route'];
  if (
    (layout !== 'vision' &&
      layout !== 'image-text' &&
      layout !== 'text-image' &&
      layout !== 'gallery') ||
    typeof key !== 'string' ||
    typeof sortOrder !== 'number' ||
    !Number.isInteger(sortOrder) ||
    typeof label !== 'string' ||
    !isTextLines(titleLines) ||
    !nullableText(body) ||
    !nullableText(note) ||
    !Array.isArray(images) ||
    !nullableText(ctaLabel) ||
    !nullableText(ctaRoute) ||
    (ctaRoute !== null &&
      (!ctaRoute.startsWith('/') ||
        ctaRoute.startsWith('//') ||
        [...ctaRoute].some(
          (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
        )))
  )
    throw new Error('Invalid story section content.');
  return {
    key,
    sortOrder,
    layout,
    label,
    titleLines,
    body,
    note,
    images: images.map(parseImage),
    ctaLabel,
    ctaRoute,
  };
}

export function parseStoryContent(value: unknown): StoryContent {
  if (!isRecord(value)) throw new Error('Invalid story page.');
  const titleLines = value['title_lines'];
  const closingLines = value['closing_lines'];
  const heroUrl = value['hero_image_url'];
  const heroAlt = value['hero_alt'];
  const sections: unknown = value['story_sections'];
  if (
    !isTextLines(titleLines) ||
    !titleLines.length ||
    !isTextLines(closingLines) ||
    !imageUrl(heroUrl) ||
    typeof heroAlt !== 'string' ||
    !Array.isArray(sections)
  ) {
    throw new Error('Invalid story page content.');
  }
  return {
    titleLines,
    closingLines,
    hero: { url: heroUrl, alt: heroAlt },
    sections: sections
      .map(parseSection)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key)),
  };
}

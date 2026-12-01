export interface KidsImage {
  readonly url: string | null;
  readonly alt: string;
}

export interface KidsContent {
  readonly title: string;
  readonly intro: string;
  readonly inspiration: string;
  readonly story: string;
  readonly storyDetail: string;
  readonly storyNote: string;
  readonly coordinated: string;
  readonly sideBySide: string;
  readonly coordinatedDetail: string;
  readonly hero: KidsImage;
  readonly editorialFirst: KidsImage;
  readonly editorialSecond: KidsImage;
}

function text(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') throw new Error('Invalid kids page content.');
  return value;
}

function image(row: Record<string, unknown>, prefix: string): KidsImage {
  const url = row[`${prefix}_image_url`];
  if (url !== null) {
    if (typeof url !== 'string' || new URL(url).protocol !== 'https:') {
      throw new Error('Invalid kids page image.');
    }
  }
  return { url, alt: text(row, `${prefix}_alt`) };
}

export function parseKidsContent(value: unknown): KidsContent {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid kids page.');
  }
  // Narrow individual fields at the network boundary instead of trusting API casts.
  const row: Record<string, unknown> = Object.fromEntries(Object.entries(value));
  return {
    title: text(row, 'title'),
    intro: text(row, 'intro'),
    inspiration: text(row, 'inspiration'),
    story: text(row, 'story'),
    storyDetail: text(row, 'story_detail'),
    storyNote: text(row, 'story_note'),
    coordinated: text(row, 'coordinated'),
    sideBySide: text(row, 'side_by_side'),
    coordinatedDetail: text(row, 'coordinated_detail'),
    hero: image(row, 'hero'),
    editorialFirst: image(row, 'editorial_first'),
    editorialSecond: image(row, 'editorial_second'),
  };
}

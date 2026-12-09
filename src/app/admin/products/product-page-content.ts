import { FormBuilder, Validators } from '@angular/forms';
import type { LocalizedText } from './product.model';
import type { ProductInformationField } from '../../shared/models/product-information';

export const PRODUCT_EDITORIAL_FIELDS = ['eyebrow', 'title', 'body', 'note'] as const;

interface ProductEditorialImage {
  readonly url: string;
  readonly alt: LocalizedText;
  readonly callouts: readonly { readonly title: LocalizedText; readonly body: LocalizedText }[];
}

export interface ProductPageContent {
  readonly information: Readonly<Record<ProductInformationField, LocalizedText>>;
  readonly editorial: Readonly<Record<(typeof PRODUCT_EDITORIAL_FIELDS)[number], LocalizedText>> & {
    readonly images: readonly ProductEditorialImage[];
  };
}

export function createProductPageForm(fb: FormBuilder, content?: ProductPageContent) {
  const form = fb.nonNullable;
  const localized = (limit: number, value?: LocalizedText) =>
    form.group({
      en: [value?.en ?? '', Validators.maxLength(limit)],
      ar: [value?.ar ?? '', Validators.maxLength(limit)],
    });
  const image = (value?: ProductEditorialImage) =>
    form.group({
      url: [value?.url ?? '', [Validators.maxLength(2048), Validators.pattern(/^https:\/\/\S+$/)]],
      alt: localized(300, value?.alt),
      callouts: form.array(
        [0, 1].map((index) =>
          form.group({
            title: localized(120, value?.callouts[index]?.title),
            body: localized(300, value?.callouts[index]?.body),
          }),
        ),
      ),
    });
  return form.group({
    information: form.group({
      details: localized(3000, content?.information.details),
      fabric: localized(3000, content?.information.fabric),
      care: localized(3000, content?.information.care),
      fit: localized(3000, content?.information.fit),
      shipping: localized(3000, content?.information.shipping),
    }),
    editorial: form.group({
      eyebrow: localized(200, content?.editorial.eyebrow),
      title: localized(200, content?.editorial.title),
      body: localized(3000, content?.editorial.body),
      note: localized(2000, content?.editorial.note),
      images: form.array([
        image(content?.editorial.images[0]),
        image(content?.editorial.images[1]),
      ]),
    }),
  });
}

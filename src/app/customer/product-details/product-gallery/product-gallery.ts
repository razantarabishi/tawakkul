import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DialogModule } from 'primeng/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { ProductImage, productGallery } from '../../catalog/catalog-content';
import { CatalogOption } from '../../catalog/catalog';
@Component({
  selector: 'app-product-gallery',
  imports: [DialogModule, NgTemplateOutlet, TranslatePipe],
  templateUrl: './product-gallery.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductGallery {
  readonly images = input.required<readonly ProductImage[]>();
  readonly name = input.required<string>();
  readonly mainUrl = input<string | null>(null);
  readonly editorial = input(false);
  readonly badge = input('');
  /** Gallery position to feature, e.g. the position of the selected colour. */
  readonly active = input(0);
  /** Emits the position of a thumbnail the shopper picked, so the matching colour can follow. */
  readonly imageSelected = output<number>();
  /** Product colours in order; colour N is shown by image N, so the lightbox can switch colour. */
  readonly colors = input<readonly CatalogOption[]>([]);
  /** Colour of the image open in the lightbox, if a colour sits at that position. */
  protected readonly lightboxColor = computed(() => {
    const index = this.lightbox();
    return index === null ? null : (this.colors()[index] ?? null);
  });
  /** Shows the colour's image in the lightbox and applies the colour to the page at once. */
  protected pickColor(index: number): void {
    const image = index < this.gallery().length ? index : 0;
    this.lightbox.set(image);
    this.featured.set(image);
    this.imageSelected.emit(index);
  }
  protected readonly language = inject(LanguageService);
  protected readonly lightbox = signal<number | null>(null);
  protected readonly current = signal(0);
  private readonly mobileGallery = viewChild<ElementRef<HTMLElement>>('mobileGallery');
  private trigger: HTMLButtonElement | null = null;
  private settle: ReturnType<typeof setTimeout> | undefined;
  protected readonly gallery = computed<readonly ProductImage[]>(() =>
    productGallery(this.images(), this.mainUrl(), this.name(), this.editorial()),
  );
  /** Requested position, falling back to the first image when it has no matching image. */
  private readonly activeIndex = computed(() => {
    const index = this.active();
    return index >= 0 && index < this.gallery().length ? index : 0;
  });
  /** Featured desktop image: follows the selected colour, or a clicked thumbnail. */
  protected readonly featured = linkedSignal(() => this.activeIndex());
  protected readonly featuredImage = computed(() => this.gallery()[this.featured()] ?? null);
  protected readonly selected = computed(() => {
    const index = this.lightbox();
    return index === null ? null : (this.gallery()[index] ?? null);
  });
  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.settle));
    // Bring the matching slide into view on mobile when the colour changes.
    effect(() => {
      const index = this.activeIndex();
      const scroller = this.mobileGallery()?.nativeElement;
      if (scroller) untracked(() => index !== this.current() && this.goTo(index, scroller));
    });
  }
  protected select(index: number): void {
    this.featured.set(index);
    this.imageSelected.emit(index);
  }
  protected open(index: number, trigger: HTMLButtonElement): void {
    if (!this.gallery()[index]?.url) return;
    this.trigger = trigger;
    this.lightbox.set(index);
  }
  protected restoreFocus(): void {
    this.trigger?.focus({ preventScroll: true });
    this.trigger = null;
  }
  protected onScroll(event: Event): void {
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement) || !target.clientWidth) return;
    const index = Math.round(Math.abs(target.scrollLeft) / target.clientWidth);
    this.current.set(index);
    // Report a swipe only once it settles, so programmatic slides do not echo back mid-animation.
    clearTimeout(this.settle);
    this.settle = setTimeout(() => {
      if (index !== this.activeIndex()) this.imageSelected.emit(index);
    }, 120);
  }
  protected goTo(index: number, scroller: HTMLElement): void {
    scroller.scrollTo({
      left: index * scroller.clientWidth * (this.language.direction() === 'rtl' ? -1 : 1),
      behavior: 'smooth',
    });
  }
  protected step(delta: number): void {
    const count = this.gallery().length;
    if (!count) return;
    const index = ((this.lightbox() ?? 0) + delta + count) % count;
    this.lightbox.set(index);
    // Keep the page in step: its featured image and colour follow the lightbox image.
    this.featured.set(index);
    this.imageSelected.emit(index);
  }
}

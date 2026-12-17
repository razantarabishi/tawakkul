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
import { ProductImage } from '../../catalog/catalog-content';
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
  protected readonly language = inject(LanguageService);
  protected readonly lightbox = signal<number | null>(null);
  protected readonly current = signal(0);
  private readonly mobileGallery = viewChild<ElementRef<HTMLElement>>('mobileGallery');
  private trigger: HTMLButtonElement | null = null;
  private settle: ReturnType<typeof setTimeout> | undefined;
  protected readonly gallery = computed<readonly ProductImage[]>(() => {
    const images = this.images();
    const cover = this.mainUrl();
    if (!cover || (images.length && !this.editorial())) return images;
    const primary = images.find((image) => image.url === cover) ?? {
      id: 'primary',
      url: cover,
      alt: this.name(),
      caption: '',
    };
    return [primary, ...images.filter((image) => image.url !== cover)];
  });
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
    if (count) this.lightbox.update((index) => ((index ?? 0) + delta + count) % count);
  }
}

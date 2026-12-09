import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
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
  protected readonly language = inject(LanguageService);
  protected readonly lightbox = signal<number | null>(null);
  protected readonly current = signal(0);
  private trigger: HTMLButtonElement | null = null;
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
  protected readonly selected = computed(() => {
    const index = this.lightbox();
    return index === null ? null : (this.gallery()[index] ?? null);
  });
  protected readonly placeholders = [0, 1, 2, 3];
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
    if (target instanceof HTMLElement && target.clientWidth)
      this.current.set(Math.round(Math.abs(target.scrollLeft) / target.clientWidth));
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

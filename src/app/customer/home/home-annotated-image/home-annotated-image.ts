import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { LanguageService } from '../../../shared/services/language.service';
import { AnnotationPosition, HomeMedia } from '../home-content';
import { HomeImage } from '../home-image/home-image';

@Component({
  selector: 'app-home-annotated-image',
  imports: [HomeImage],
  templateUrl: './home-annotated-image.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeAnnotatedImage {
  readonly media = input.required<Pick<HomeMedia, 'url' | 'alt' | 'annotations'>>();
  readonly square = input(false);
  readonly contained = input(false);
  protected readonly language = inject(LanguageService);
  protected readonly positions: Record<AnnotationPosition, string> = {
    'upper-right': 'start-[52%] top-[18%]',
    'middle-left': 'end-[52%] top-[50%]',
    'lower-right': 'start-[62%] top-[80%]',
    'bottom-left': 'end-[50%] top-[88%]',
  };
  protected readonly containedPositions: Record<AnnotationPosition, string> = {
    'upper-right': 'start-[44%] top-[20%]',
    'middle-left': 'end-[44%] top-[68%]',
    'lower-right': 'start-[44%] top-[72%]',
    'bottom-left': 'end-[44%] top-[76%]',
  };
  protected number(index: number): string {
    return this.language
      .formatInteger(index + 1)
      .padStart(2, this.language.language() === 'ar' ? '٠' : '0');
  }
}

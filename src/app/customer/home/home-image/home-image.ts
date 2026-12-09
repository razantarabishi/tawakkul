import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HomeMedia } from '../home-content';

@Component({
  selector: 'app-home-image',
  templateUrl: './home-image.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
})
export class HomeImage {
  readonly media = input<Pick<HomeMedia, 'url' | 'alt'>>();
  readonly shape = input<'portrait' | 'square' | 'landscape' | 'hero' | 'tall'>('portrait');
  readonly eager = input(false);
}

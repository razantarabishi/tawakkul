import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HomeMedia } from '../home-content';

@Component({
  selector: 'app-home-image',
  templateUrl: './home-image.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
})
export class HomeImage {
  readonly media = input<HomeMedia>();
  readonly shape = input<'portrait' | 'square' | 'landscape' | 'hero'>('portrait');
  readonly eager = input(false);
}

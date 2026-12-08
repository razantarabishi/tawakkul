import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'app-image-placeholder',
  templateUrl: './image-placeholder.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
})
export class ImagePlaceholder {
  readonly shape = input<'portrait' | 'editorial' | 'hero' | 'landscape'>('portrait');
  readonly image = input<{ readonly url: string | null; readonly alt: string }>();
}

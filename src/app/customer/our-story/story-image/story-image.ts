import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { StoryImage as StoryImageContent } from '../story-content';

@Component({
  selector: 'app-story-image',
  templateUrl: './story-image.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
})
export class StoryImage {
  readonly image = input<StoryImageContent>();
  readonly shape = input<'hero' | 'portrait' | 'square' | 'gallery'>('portrait');
}

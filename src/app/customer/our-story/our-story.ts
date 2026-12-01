import { ChangeDetectionStrategy, Component, inject, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../shared/services/language.service';
import { StoryContentService } from './story-content.service';
import { StoryImage } from './story-image/story-image';

@Component({
  selector: 'app-our-story',
  imports: [RouterLink, StoryImage, TranslatePipe],
  providers: [StoryContentService],
  templateUrl: './our-story.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OurStory {
  private readonly language = inject(LanguageService);
  private readonly contentService = inject(StoryContentService);
  protected readonly story = resource({
    params: () => this.language.language(),
    loader: ({ params, abortSignal }) => this.contentService.load(params, abortSignal),
  });
}

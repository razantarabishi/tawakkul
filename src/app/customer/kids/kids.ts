import { ChangeDetectionStrategy, Component, inject, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ImagePlaceholder } from '../../shared/components/image-placeholder/image-placeholder';
import { LanguageService } from '../../shared/services/language.service';
import { KidsContentService } from './kids-content.service';

@Component({
  selector: 'app-kids',
  imports: [ImagePlaceholder, RouterLink, TranslatePipe],
  templateUrl: './kids.html',
  providers: [KidsContentService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Kids {
  private readonly language = inject(LanguageService);
  private readonly contentService = inject(KidsContentService);
  protected readonly content = resource({
    params: () => this.language.language(),
    loader: ({ params, abortSignal }) => this.contentService.load(params, abortSignal),
  });
}

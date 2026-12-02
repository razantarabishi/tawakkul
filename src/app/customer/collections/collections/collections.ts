import { ChangeDetectionStrategy, Component, inject, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { CatalogService } from '../../catalog/catalog.service';
import { CollectionCard } from '../collection-card/collection-card';
@Component({
  selector: 'app-collections',
  imports: [RouterLink, TranslatePipe, CollectionCard],
  providers: [CatalogService],
  templateUrl: './collections.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Collections {
  private readonly language = inject(LanguageService);
  private readonly service = inject(CatalogService);
  protected readonly content = resource({
    params: () => this.language.language(),
    loader: ({ params, abortSignal }) => this.service.collections(params, abortSignal),
  });
  protected readonly placeholders = [0, 1, 2, 3, 4, 5];
}

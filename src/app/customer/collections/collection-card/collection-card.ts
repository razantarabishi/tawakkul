import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { CatalogCollection } from '../../catalog/catalog-content';
@Component({
  selector: 'app-collection-card',
  imports: [RouterLink, TranslatePipe],
  templateUrl: './collection-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionCard {
  readonly collection = input.required<CatalogCollection>();
  readonly index = input.required<number>();
  protected readonly language = inject(LanguageService);
  protected number(): string {
    return this.language
      .formatInteger(this.index() + 1)
      .padStart(2, this.language.language() === 'ar' ? '٠' : '0');
  }
}

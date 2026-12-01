import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../shared/services/language.service';

@Component({
  selector: 'app-wishlist',
  imports: [RouterLink, TranslatePipe],
  templateUrl: './wishlist.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Wishlist {
  private readonly languageService = inject(LanguageService);
  // Catalog and saved-product integration are not available in the storefront yet.
  protected readonly savedCount = computed(() => this.languageService.formatInteger(0));
}

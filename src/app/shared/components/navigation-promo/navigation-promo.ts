import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
export interface NavigationPromoContent {
  readonly id: string;
  readonly placement: 'featured' | 'secondary' | 'mobile';
  readonly title: string;
  readonly description: string;
  readonly route: string;
  readonly imageUrl: string | null;
}
@Component({
  selector: 'app-navigation-promo',
  imports: [RouterLink],
  templateUrl: './navigation-promo.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NavigationPromo {
  readonly promo = input.required<NavigationPromoContent>();
  readonly compact = input(false);
  readonly mobile = input(false);
  readonly selected = output<void>();
}

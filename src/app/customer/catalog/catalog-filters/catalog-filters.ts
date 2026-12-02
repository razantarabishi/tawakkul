import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CatalogFilter, CatalogSelection, FilterKind } from '../catalog';

@Component({
  selector: 'app-catalog-filters',
  imports: [],
  templateUrl: './catalog-filters.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogFilters {
  readonly groups = input.required<readonly CatalogFilter[]>();
  readonly selection = input.required<CatalogSelection>();
  readonly idPrefix = input('catalog');
  readonly changed = output<{ kind: FilterKind; value: string }>();
}

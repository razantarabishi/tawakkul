import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { CatalogFilter, CatalogOption, CatalogSelection, FilterKind } from '../catalog';

/** Options shown per long group until the shopper asks for more; other groups show all. */
const COLLAPSED: Partial<Record<FilterKind, number>> = { category: 6, color: 4 };

@Component({
  selector: 'app-catalog-filters',
  imports: [TranslatePipe],
  templateUrl: './catalog-filters.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogFilters {
  readonly groups = input.required<readonly CatalogFilter[]>();
  readonly selection = input.required<CatalogSelection>();
  readonly idPrefix = input('catalog');
  readonly changed = output<{ kind: FilterKind; value: string }>();
  /** Groups the shopper expanded with "More". */
  protected readonly expanded = signal<ReadonlySet<FilterKind>>(new Set());
  /**
   * Options to show for each group: a collapsed group shows its first few,
   * plus any selected option further down so an active filter is never hidden.
   */
  protected readonly visible = computed(() => {
    const visible = new Map<FilterKind, { options: readonly CatalogOption[]; hidden: number }>();
    for (const group of this.groups()) {
      const limit = COLLAPSED[group.kind];
      if (!limit || group.options.length <= limit || this.expanded().has(group.kind)) {
        visible.set(group.kind, { options: group.options, hidden: 0 });
        continue;
      }
      const selected = this.selection()[group.kind];
      const options = group.options.filter(
        (option, index) => index < limit || selected.includes(option.value),
      );
      visible.set(group.kind, { options, hidden: group.options.length - options.length });
    }
    return visible;
  });
  /** True when the group can be folded back to its first few options. */
  protected collapsible(group: CatalogFilter): boolean {
    const limit = COLLAPSED[group.kind];
    return !!limit && group.options.length > limit;
  }
  protected toggle(kind: FilterKind): void {
    this.expanded.update((expanded) => {
      const next = new Set(expanded);
      if (!next.delete(kind)) next.add(kind);
      return next;
    });
  }
}

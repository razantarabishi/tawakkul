import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Paginator, PaginatorState } from 'primeng/paginator';
import { LanguageService } from '../../services/language.service';

export interface PaginationChange {
  readonly page: number;
  readonly pageSize: number;
}

@Component({
  selector: 'app-pagination',
  imports: [Paginator, TranslatePipe],
  templateUrl: './pagination.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
})
export class Pagination {
  readonly page = input(1);
  readonly pageSize = input(10);
  readonly totalItems = input(0);
  readonly pageSizeOptions = input<readonly number[]>([10, 20, 50]);
  readonly loading = input(false);
  readonly pageChange = output<PaginationChange>();
  protected readonly language = inject(LanguageService);
  protected readonly sizes = computed(() =>
    [...new Set([...this.pageSizeOptions(), this.pageSize()])]
      .filter((value) => Number.isSafeInteger(value) && value > 0)
      .sort((a, b) => a - b),
  );
  protected readonly first = computed(() => (Math.max(1, this.page()) - 1) * this.pageSize());

  constructor() {
    effect(() => {
      if (this.loading()) return;
      const last = Math.max(1, Math.ceil(this.totalItems() / this.pageSize()));
      const next = Math.min(last, Math.max(1, this.page()));
      if (next !== this.page()) this.pageChange.emit({ page: next, pageSize: this.pageSize() });
    });
  }

  protected change(event: PaginatorState): void {
    if (this.loading()) return;
    const pageSize = event.rows ?? this.pageSize();
    if (!this.sizes().includes(pageSize)) return;
    const page = pageSize === this.pageSize() ? (event.page ?? 0) + 1 : 1;
    const last = Math.max(1, Math.ceil(this.totalItems() / pageSize));
    const next = Math.min(last, Math.max(1, page));
    if (next !== this.page() || pageSize !== this.pageSize())
      this.pageChange.emit({ page: next, pageSize });
  }
}

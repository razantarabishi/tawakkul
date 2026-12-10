import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { GuideText } from '../../shared/models/size-guide';
import { SizeGuideService } from '../../shared/services/size-guide.service';
import { LanguageService } from '../../shared/services/language.service';

@Component({
  selector: 'app-size-guide',
  imports: [TranslatePipe, RouterLink],
  templateUrl: './size-guide.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SizeGuidePage {
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly service = inject(SizeGuideService);
  private readonly language = inject(LanguageService);
  protected readonly product = computed(() => this.query().get('product'));
  protected readonly selected = signal('');
  protected readonly unit = signal<'cm' | 'in' | null>(null);
  protected readonly state = resource({
    params: () => ({ product: this.product() }),
    loader: ({ params, abortSignal }) => {
      if (params.product && !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(params.product))
        throw new Error('INVALID');
      return this.service.customer(params.product, abortSignal);
    },
  });
  protected readonly guides = computed(() => (this.state.hasValue() ? this.state.value() : []));
  protected readonly guide = computed(
    () => this.guides().find((g) => g.id === this.selected()) ?? this.guides()[0],
  );
  protected readonly displayUnit = computed(
    () => this.unit() ?? this.guide()?.content.unit ?? 'cm',
  );
  protected localized(value: GuideText): string {
    return value[this.language.language()] || value.en || value.ar;
  }
  protected select(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.selected.set(event.target.value);
      this.unit.set(null);
    }
  }
  protected measurement(value: number | null): string {
    if (value === null) return '—';
    const from = this.guide()?.content.unit;
    const result =
      from === this.displayUnit()
        ? value
        : this.displayUnit() === 'cm'
          ? value * 2.54
          : value / 2.54;
    return new Intl.NumberFormat(this.language.language(), { maximumFractionDigits: 2 }).format(
      result,
    );
  }
}

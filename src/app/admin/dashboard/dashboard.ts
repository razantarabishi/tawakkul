import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HighchartsChartComponent, providePartialHighcharts } from 'highcharts-angular';
import type { Options } from 'highcharts';
import { TableModule } from 'primeng/table';
import { FormControl } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { LanguageService } from '../../shared/services/language.service';
import { DashboardService } from './dashboard.service';

@Component({
  selector: 'app-dashboard',
  imports: [TranslatePipe, HighchartsChartComponent, TableModule, FormFields],
  providers: [
    DashboardService,
    providePartialHighcharts({ modules: () => [import('highcharts/esm/modules/accessibility')] }),
  ],
  templateUrl: './dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard {
  protected readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);
  private readonly service = inject(DashboardService);
  protected readonly days = signal(30);
  protected readonly periods = [7, 30, 90];
  protected readonly periodControl = new FormControl('30', { nonNullable: true });
  protected readonly periodFields = computed<readonly FormField[]>(() => [
    {
      kind: 'select',
      id: 'dashboard-period',
      labelKey: 'ADMIN.ANALYTICS.PERIOD',
      control: this.periodControl,
      options: this.periods.map((value) => ({
        value: String(value),
        label: 'ADMIN.ANALYTICS.DAYS',
        params: { days: this.language.formatInteger(value) },
      })),
    },
  ]);
  protected readonly compare = signal(true);
  protected readonly content = resource({
    params: () => this.days(),
    loader: ({ params, abortSignal }) => this.service.load(params, abortSignal),
  });
  protected readonly data = computed(() =>
    this.content.hasValue() ? this.content.value() : undefined,
  );
  protected readonly metrics = computed(() => {
    const data = this.data();
    if (!data) return [];
    return [
      { key: 'PRODUCTS', value: data.summary.products, icon: 'pi-tag' },
      { key: 'PUBLISHED', value: data.summary.publishedProducts, icon: 'pi-check-circle' },
      { key: 'VARIANTS', value: data.summary.variants, icon: 'pi-box' },
      { key: 'AVAILABLE', value: data.summary.availableVariants, icon: 'pi-check-square' },
      { key: 'ACTIVE_CATEGORIES', value: data.summary.activeCategories, icon: 'pi-th-large' },
      { key: 'MESSAGES', value: data.summary.messages, icon: 'pi-envelope' },
    ];
  });
  protected readonly tableRows = computed(() => [...(this.data()?.tables ?? [])]);
  protected readonly activityOptions = computed<Options>(() => {
    this.language.language();
    const points = this.data()?.activity ?? [];
    const label = (key: string): string => this.translate.instant('ADMIN.ANALYTICS.' + key);
    return {
      chart: { type: 'areaspline', height: 320, backgroundColor: 'transparent' },
      title: { text: undefined },
      credits: { enabled: false },
      xAxis: {
        categories: points.map((point) => this.formatDate(point.day)),
        tickInterval: Math.max(1, Math.floor(points.length / 6)),
      },
      yAxis: { title: { text: label('RECORDS') }, allowDecimals: false, min: 0 },
      tooltip: { shared: true },
      plotOptions: { areaspline: { fillOpacity: 0.06, marker: { enabled: false } } },
      series: [
        {
          type: 'areaspline',
          name: label('NEW_PRODUCTS'),
          color: '#811a3d',
          data: points.map((p) => p.products),
        },
        {
          type: 'areaspline',
          name: label('NEW_MESSAGES'),
          color: '#697b70',
          data: points.map((p) => p.messages),
        },
        ...(this.compare()
          ? [
              {
                type: 'areaspline' as const,
                name: label('PREVIOUS_PRODUCTS'),
                color: '#cc879e',
                dashStyle: 'Dash' as const,
                data: points.map((p) => p.previousProducts),
              },
              {
                type: 'areaspline' as const,
                name: label('PREVIOUS_MESSAGES'),
                color: '#a0b5a7',
                dashStyle: 'Dash' as const,
                data: points.map((p) => p.previousMessages),
              },
            ]
          : []),
      ],
    };
  });
  protected readonly categoryOptions = computed<Options>(() => {
    this.language.language();
    return {
      chart: { type: 'bar', height: 320, backgroundColor: 'transparent' },
      title: { text: undefined },
      credits: { enabled: false },
      xAxis: {
        categories: (this.data()?.categories ?? []).map(
          (c) => c.name[this.language.language()] || c.name.en,
        ),
      },
      yAxis: { title: { text: undefined }, allowDecimals: false, min: 0 },
      legend: { enabled: false },
      series: [
        {
          type: 'bar',
          name: this.translate.instant('ADMIN.ANALYTICS.PRODUCTS'),
          color: '#811a3d',
          data: (this.data()?.categories ?? []).map((c) => c.count),
        },
      ],
    };
  });
  constructor() {
    this.periodControl.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      const days = Number(value);
      if (this.periods.includes(days)) this.days.set(days);
    });
  }
  protected formatDate(value: string): string {
    return new Intl.DateTimeFormat(this.language.language(), {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(value));
  }
}

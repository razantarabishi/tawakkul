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
import type { Options, SeriesAreasplineOptions } from 'highcharts';
import { TableModule } from 'primeng/table';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LanguageService } from '../../shared/services/language.service';
import { DashboardService } from './dashboard.service';
import { RouterLink } from '@angular/router';
import { InventoryService } from '../inventory/inventory.service';
import { InventoryText } from '../inventory/inventory.model';
import { OrderRequest } from '../../shared/models/order-request';
import { REQUEST_STATUSES } from '../../shared/models/tailoring';

interface OverviewMetric {
  readonly key: string;
  readonly titleKey: string;
  readonly hint: string;
  readonly values: readonly {
    readonly current: string;
    readonly previous: string | null;
    readonly change: number | null;
  }[];
}

@Component({
  selector: 'app-dashboard',
  imports: [TranslatePipe, HighchartsChartComponent, TableModule, ReactiveFormsModule, RouterLink],
  providers: [
    DashboardService,
    InventoryService,
    providePartialHighcharts({ modules: () => [import('highcharts/esm/modules/accessibility')] }),
  ],
  templateUrl: './dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard {
  protected readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);
  private readonly service = inject(DashboardService);
  private readonly document = inject(DOCUMENT);
  protected readonly days = signal(30);
  protected readonly periods = [7, 30, 90];
  protected readonly periodControl = new FormControl('30', { nonNullable: true });
  protected readonly compare = signal(true);
  protected readonly chartView = signal<'orders' | 'catalog'>('orders');
  protected readonly orders = resource({
    loader: ({ abortSignal }) => this.service.loadOrders(abortSignal),
  });
  protected readonly inventory = resource({
    loader: ({ abortSignal }) => this.service.loadInventory(abortSignal),
  });
  protected readonly history = resource({
    loader: ({ abortSignal }) => this.service.loadInventory(abortSignal, true),
  });
  protected readonly recentOrders = computed(() =>
    this.orders.hasValue() ? this.orders.value() : [],
  );
  protected readonly selectedOrders = computed(() => {
    const start = this.periodStart();
    return this.ordersBetween(start, start + this.days() * 86400000);
  });
  protected readonly previousOrders = computed(() =>
    this.ordersBetween(this.periodStart() - this.days() * 86400000, this.periodStart()),
  );

  private ordersBetween(start: number, end: number): readonly OrderRequest[] {
    return this.recentOrders().filter(
      (order) => Date.parse(order.created_at) >= start && Date.parse(order.created_at) < end,
    );
  }

  private merchandiseTotals(orders: readonly OrderRequest[]) {
    const totals = new Map<string, number>();
    for (const order of orders)
      for (const item of order.items)
        if (item.status !== 'cancelled')
          totals.set(
            item.currency,
            (totals.get(item.currency) ?? 0) + item.unit_price * item.quantity,
          );
    return [...totals].map(([currency, amount]) => ({ currency, amount }));
  }

  protected readonly overviewMetrics = computed<readonly OverviewMetric[]>(() => {
    this.language.language();
    const current = this.selectedOrders().length;
    const previous = this.previousOrders().length;
    const previousValues = this.merchandiseTotals(this.previousOrders());
    const count = (value: number | null) =>
      value === null
        ? []
        : [
            {
              current: this.language.formatInteger(value),
              previous: null,
              change: null,
            },
          ];
    return [
      {
        key: 'ORDER_VALUE',
        titleKey: 'ADMIN.STORE_OVERVIEW.ORDER_VALUE',
        hint: 'ADMIN.STORE_OVERVIEW.ITEM_VALUE_HINT',
        values: this.orderValues().map((value) => {
          const prior =
            previousValues.find((previous) => previous.currency === value.currency)?.amount ?? 0;
          return {
            current: this.money(value.amount, value.currency),
            previous: this.money(prior, value.currency),
            change: prior > 0 ? (value.amount - prior) / prior : null,
          };
        }),
      },
      {
        key: 'TOTAL_ORDERS',
        titleKey: 'ADMIN.STORE_OVERVIEW.RECENT_ORDERS',
        hint: 'ADMIN.STORE_OVERVIEW.ORDER_SCOPE',
        values: this.orders.hasValue()
          ? [
              {
                current: this.language.formatInteger(current),
                previous: this.language.formatInteger(previous),
                change: previous > 0 ? (current - previous) / previous : null,
              },
            ]
          : [],
      },
      {
        key: 'PUBLISHED',
        titleKey: 'ADMIN.ANALYTICS.PUBLISHED',
        hint: 'ADMIN.ANALYTICS.ALL_TIME',
        values: count(this.data()?.summary.publishedProducts ?? null),
      },
      {
        key: 'AVAILABLE_UNITS',
        titleKey: 'ADMIN.STORE_OVERVIEW.AVAILABLE_UNITS',
        hint: 'ADMIN.STORE_OVERVIEW.COUNTED_STOCK',
        values: count(this.inventory.hasValue() ? this.inventory.value().summary.available : null),
      },
      {
        key: 'ACTIVE_CATEGORIES',
        titleKey: 'ADMIN.ANALYTICS.ACTIVE_CATEGORIES',
        hint: 'ADMIN.ANALYTICS.ALL_TIME',
        values: count(this.data()?.summary.activeCategories ?? null),
      },
      {
        key: 'MESSAGES',
        titleKey: 'ADMIN.ANALYTICS.MESSAGES',
        hint: 'ADMIN.ANALYTICS.ALL_TIME',
        values: count(this.data()?.summary.messages ?? null),
      },
    ];
  });
  protected readonly orderSparkline = computed(() => {
    const start = this.periodStart();
    const counts = Array.from(
      { length: this.days() },
      (_, i) => this.ordersBetween(start + i * 86400000, start + (i + 1) * 86400000).length,
    );
    const max = Math.max(1, ...counts);
    return counts
      .map(
        (value, i) =>
          (i ? 'L' : 'M') +
          ((i * 80) / (counts.length - 1)).toFixed(2) +
          ',' +
          (30 - (value / max) * 26).toFixed(2),
      )
      .join(' ');
  });
  protected percent(value: number): string {
    return new Intl.NumberFormat(this.language.language(), {
      style: 'percent',
      maximumFractionDigits: 1,
      signDisplay: 'exceptZero',
    }).format(value);
  }
  protected exportOverview(): void {
    const t = (key: string): string => this.translate.instant('ADMIN.STORE_OVERVIEW.' + key);
    const rows = [
      [t('METRIC'), t('CURRENT'), t('PREVIOUS'), t('SCOPE_LABEL')],
      ...this.overviewMetrics().flatMap((metric) =>
        metric.values.length
          ? metric.values.map((value) => [
              this.translate.instant(metric.titleKey),
              value.current,
              this.compare() ? (value.previous ?? '—') : '—',
              this.translate.instant(metric.hint),
            ])
          : [
              [
                this.translate.instant(metric.titleKey),
                '—',
                '—',
                this.translate.instant(metric.hint),
              ],
            ],
      ),
      [
        t('PERIOD_LABEL'),
        this.translate.instant('ADMIN.ANALYTICS.DAYS', { days: this.days() }),
        '',
        t('ORDER_SCOPE'),
      ],
    ];
    const csv =
      '\uFEFF' +
      rows
        .map((row) =>
          row
            .map(
              (value) =>
                '"' + (/^[=+\-@\t\r\n]/.test(value) ? "'" : '') + value.replace(/"/g, '""') + '"',
            )
            .join(','),
        )
        .join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = this.document.createElement('a');
    link.href = url;
    link.download = 'tawakkul-overview-' + this.days() + '-days.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  protected readonly orderValues = computed(() => this.merchandiseTotals(this.selectedOrders()));
  protected readonly orderStatuses = computed(() =>
    [...REQUEST_STATUSES, 'mixed'].map((status) => ({
      status,
      count: this.selectedOrders().filter((order) => this.orderStatus(order) === status).length,
    })),
  );
  protected readonly customRequests = computed(() =>
    this.selectedOrders().flatMap((order) =>
      order.items.filter((item) => item.measurements !== null).map((item) => ({ order, item })),
    ),
  );
  protected readonly customMetrics = computed(() =>
    ['submitted', 'under_review', 'approved', 'in_production'].map((status) => ({
      status,
      count: this.customRequests().filter((row) => row.item.status === status).length,
    })),
  );
  protected readonly orderedProducts = computed(() => {
    // Historical names and prices come from order snapshots, never the current catalog.
    const products = new Map<
      string,
      {
        key: string;
        name: Record<string, string>;
        currency: string;
        quantity: number;
        amount: number;
      }
    >();
    for (const order of this.selectedOrders())
      for (const item of order.items) {
        if (item.status === 'cancelled') continue;
        const key = JSON.stringify([Object.entries(item.product_name).sort(), item.currency]);
        const product = products.get(key) ?? {
          key,
          name: item.product_name,
          currency: item.currency,
          quantity: 0,
          amount: 0,
        };
        product.quantity += item.quantity;
        product.amount += item.quantity * item.unit_price;
        products.set(key, product);
      }
    return [...products.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5);
  });
  protected readonly orderChartOptions = computed<Options>(() => {
    this.language.language();
    const start = this.periodStart();
    const currencies = [
      ...new Set(
        [...this.selectedOrders(), ...(this.compare() ? this.previousOrders() : [])].flatMap(
          (order) =>
            order.items.filter((item) => item.status !== 'cancelled').map((item) => item.currency),
        ),
      ),
    ];
    const dates = Array.from({ length: this.days() }, (_, i) =>
      new Date(start + i * 86400000).toISOString().slice(0, 10),
    );
    return {
      chart: { type: 'areaspline', height: 300, backgroundColor: 'transparent' },
      title: { text: undefined },
      credits: { enabled: false },
      xAxis: {
        categories: dates.map((day) => this.formatDate(day)),
        tickInterval: Math.max(1, Math.floor(this.days() / 6)),
        lineColor: '#e4e3e7',
      },
      yAxis: {
        min: 0,
        title: { text: this.translate.instant('ADMIN.STORE_OVERVIEW.ORDER_VALUE') },
        gridLineColor: '#f0eff2',
      },
      tooltip: { shared: true },
      legend: { enabled: true },
      plotOptions: { areaspline: { fillOpacity: 0.05, marker: { enabled: false }, lineWidth: 2 } },
      series: currencies.flatMap((currency, index) => {
        const current: SeriesAreasplineOptions = {
          type: 'areaspline',
          name: currency,
          color: ['#811a3d', '#697b70', '#aa7e55'][index % 3],
          data: this.dailyOrderValues(start, currency),
        };
        return this.compare()
          ? [
              current,
              {
                type: 'areaspline' as const,
                name: currency + ' · ' + this.translate.instant('ADMIN.STORE_OVERVIEW.PREVIOUS'),
                color: current.color,
                dashStyle: 'Dash' as const,
                fillOpacity: 0,
                data: this.dailyOrderValues(start - this.days() * 86400000, currency),
              },
            ]
          : [current];
      }),
    };
  });
  private dailyOrderValues(start: number, currency: string): number[] {
    return Array.from({ length: this.days() }, (_, i) =>
      this.ordersBetween(start + i * 86400000, start + (i + 1) * 86400000).reduce(
        (sum, order) =>
          sum +
          order.items
            .filter((item) => item.currency === currency && item.status !== 'cancelled')
            .reduce((value, item) => value + item.unit_price * item.quantity, 0),
        0,
      ),
    );
  }

  private periodStart(): number {
    const end = this.data()?.generatedAt ?? new Date().toISOString();
    return Date.parse(end.slice(0, 10) + 'T00:00:00Z') - (this.days() - 1) * 86400000;
  }
  protected orderStatus(order: OrderRequest): string {
    const statuses = new Set(order.items.map((item) => item.status));
    return statuses.size === 1 ? order.items[0].status : 'mixed';
  }
  protected statusKey(status: string): string {
    return status === 'mixed' ? 'ORDERS.MIXED' : 'TAILOR.STATUS.' + status;
  }
  protected localized(name: InventoryText | Readonly<Record<string, string>>): string {
    return name[this.language.language()] || name['en'] || name['ar'] || '—';
  }
  protected money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.language.language(), { style: 'currency', currency }).format(
      amount,
    );
  }
  protected orderTotal(order: OrderRequest): string {
    if (order.checkout_quote)
      return this.money(order.checkout_quote.total, order.checkout_quote.currency);
    const totals = new Map<string, number>();
    for (const item of order.items)
      totals.set(item.currency, (totals.get(item.currency) ?? 0) + item.unit_price * item.quantity);
    return [...totals].map(([currency, amount]) => this.money(amount, currency)).join(' · ');
  }
  protected refresh(): void {
    this.content.reload();
    this.orders.reload();
    this.inventory.reload();
    this.history.reload();
  }
  protected readonly content = resource({
    params: () => this.days(),
    loader: ({ params, abortSignal }) => this.service.load(params, abortSignal),
  });
  protected readonly data = computed(() =>
    this.content.hasValue() ? this.content.value() : undefined,
  );
  protected readonly stockMetrics = computed(() => {
    if (!this.inventory.hasValue()) return [];
    const summary = this.inventory.value().summary;
    return [
      { key: 'LOW_STOCK', value: summary.low },
      { key: 'OUT_STOCK', value: summary.out },
      { key: 'UNCOUNTED', value: summary.uncounted },
    ];
  });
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

import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../shared/services/language.service';

@Component({
  selector: 'app-dashboard',
  imports: [TranslatePipe, RouterLink],
  templateUrl: './dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard {
  private readonly language = inject(LanguageService);
  protected readonly period = signal('DAY');
  protected readonly periods = ['DAY', 'WEEK', 'MONTH', 'YEAR'];
  protected readonly compare = signal(true);
  // Explicitly requested static preview. These values never represent live store data.
  protected readonly metrics = computed(() => {
    const money = (value: number) =>
      new Intl.NumberFormat(this.language.language(), {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
      }).format(value);
    return [
      { key: 'REVENUE', value: money(9366), change: '+110.5%' },
      { key: 'ORDERS_TOTAL', value: '34', change: '+78.9%' },
      { key: 'PROFIT', value: money(5244), change: '+110.4%' },
      { key: 'AVERAGE_ORDER', value: money(275.47), change: '+17.6%' },
      { key: 'CUSTOMERS_TOTAL', value: '34', change: '0.0%' },
      { key: 'CONVERSION', value: '—', change: '' },
    ];
  });
  protected readonly statuses = [
    { key: 'PENDING', count: 3, width: 'w-[4%]', color: 'bg-amber-600' },
    { key: 'CONFIRMED', count: 4, width: 'w-[5%]', color: 'bg-[#811a3d]' },
    { key: 'PROCESSING', count: 2, width: 'w-[3%]', color: 'bg-[#811a3d]' },
    { key: 'READY', count: 2, width: 'w-[3%]', color: 'bg-[#811a3d]' },
    { key: 'SHIPPED', count: 1, width: 'w-[2%]', color: 'bg-[#811a3d]' },
    { key: 'DELIVERED', count: 80, width: 'w-full', color: 'bg-[#811a3d]' },
    { key: 'CANCELLED', count: 1, width: 'w-[2%]', color: 'bg-gray-400' },
    { key: 'RETURNED', count: 3, width: 'w-[4%]', color: 'bg-gray-400' },
  ];
  protected readonly chart = computed(() => {
    const values =
      this.period() === 'WEEK'
        ? [5, 35, 18, 60, 28, 78, 45]
        : this.period() === 'MONTH'
          ? [20, 50, 35, 80]
          : this.period() === 'YEAR'
            ? [15, 45, 27, 55, 38, 65, 42, 75, 50, 85, 62, 90]
            : [
                0, 65, 7, 0, 58, 0, 45, 35, 16, 56, 0, 34, 0, 22, 0, 0, 14, 0, 50, 12, 55, 0, 39,
                46, 54, 0, 58, 45, 86, 28, 0,
              ];
    return values
      .map((value, index) => `${(index * 900) / (values.length - 1)},${240 - value * 2.4}`)
      .join(' ');
  });
}

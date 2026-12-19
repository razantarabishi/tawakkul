import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Popover } from 'primeng/popover';
import { LanguageService } from '../../../shared/services/language.service';
import { AdminOrderNotifications } from '../../shared/services/admin-order-notifications';

@Component({
  selector: 'app-order-notification-bell',
  imports: [DatePipe, RouterLink, TranslatePipe, Popover],
  templateUrl: './order-notification-bell.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderNotificationBell {
  protected readonly notifications = inject(AdminOrderNotifications);
  protected readonly language = inject(LanguageService);

  /**
   * PrimeNG derives the arrow position from the container's border radius, which
   * misplaces it with the rounded panel and on narrow screens where the panel is
   * stretched to the viewport. Point the arrow at the bell's centre instead.
   */
  protected alignArrow(panel: Popover, bell: HTMLElement): void {
    const container = panel.container;
    if (!container) return;
    // offsetLeft ignores the opening animation's transform, unlike getBoundingClientRect.
    const bellRect = bell.getBoundingClientRect();
    const bellCenter = bellRect.left + bellRect.width / 2 + window.scrollX;
    const center = bellCenter - container.offsetLeft;
    container.style.setProperty(
      '--p-popover-arrow-left',
      `calc(${center}px - var(--p-popover-arrow-offset))`,
    );
  }
}

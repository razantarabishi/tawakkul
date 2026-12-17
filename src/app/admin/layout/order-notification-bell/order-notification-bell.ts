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
}

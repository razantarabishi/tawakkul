import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../shared/services/language.service';
import { AdminOrderNotifications } from '../shared/services/admin-order-notifications';

@Component({
  selector: 'app-messages',
  imports: [DatePipe, RouterLink, TranslatePipe],
  templateUrl: './messages.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Messages {
  protected readonly notifications = inject(AdminOrderNotifications);
  protected readonly language = inject(LanguageService);

  constructor() {
    this.notifications.page.set(1);
    inject(DestroyRef).onDestroy(() => this.notifications.page.set(undefined));
  }

  protected changePage(delta: number): void {
    this.notifications.page.update((page) => Math.max(1, (page ?? 1) + delta));
  }
}

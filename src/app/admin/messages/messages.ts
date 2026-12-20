import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../shared/services/language.service';
import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
import { AdminOrderNotifications } from '../shared/services/admin-order-notifications';

@Component({
  selector: 'app-messages',
  imports: [DatePipe, RouterLink, TranslatePipe, Pagination],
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

  protected pageChanged({ page, pageSize }: PaginationChange): void {
    this.notifications.pageSize.set(pageSize);
    this.notifications.page.set(page);
  }
}

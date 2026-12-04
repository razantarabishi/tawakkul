import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Toast } from 'primeng/toast';

@Component({
  selector: 'app-notification-toast',
  imports: [Toast, TranslatePipe],
  templateUrl: './notification-toast.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationToast {}

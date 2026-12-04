import { inject, Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';

type NotificationSeverity = 'success' | 'error' | 'warn' | 'info';
type NotificationParams = Record<string, string | number>;

export interface NotificationOptions {
  readonly titleKey?: string;
  readonly params?: NotificationParams;
}

const ICONS: Record<NotificationSeverity, string> = {
  success: 'pi pi-check-circle',
  error: 'pi pi-times-circle',
  warn: 'pi pi-exclamation-triangle',
  info: 'pi pi-info-circle',
};

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly messages = inject(MessageService);
  private readonly translate = inject(TranslateService);

  success(messageKey: string, options: NotificationOptions = {}): void {
    this.show('success', messageKey, options);
  }

  error(messageKey: string, options: NotificationOptions = {}): void {
    this.show('error', messageKey, options);
  }

  warn(messageKey: string, options: NotificationOptions = {}): void {
    this.show('warn', messageKey, options);
  }

  info(messageKey: string, options: NotificationOptions = {}): void {
    this.show('info', messageKey, options);
  }

  private show(
    severity: NotificationSeverity,
    messageKey: string,
    options: NotificationOptions,
  ): void {
    this.messages.add({
      key: 'app-notifications',
      severity,
      icon: ICONS[severity],
      summary: this.translate.instant(
        options.titleKey ?? `NOTIFICATIONS.${severity.toUpperCase()}`,
      ),
      detail: this.translate.instant(messageKey, options.params),
      life: severity === 'error' || severity === 'warn' ? 8000 : 5000,
      closable: true,
    });
  }
}

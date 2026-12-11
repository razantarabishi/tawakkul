import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { LanguageService } from '../../../shared/services/language.service';
import { NotificationService } from '../../../shared/services/notification.service';
import { AdminPdfReport, buildAdminPdf } from './admin-pdf-document';

@Injectable()
export class AdminPdf {
  private readonly document = inject(DOCUMENT);
  private readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);
  private readonly notifications = inject(NotificationService);
  readonly busy = signal(false);
  private font: Promise<string> | undefined;

  async download(report: AdminPdfReport): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const doc = await buildAdminPdf(
        report,
        await this.loadFont(),
        this.language.direction() === 'rtl',
        this.translate.instant('ADMIN.PDF.PAGE'),
      );
      await doc.save(report.filename.replace(/\.pdf$/i, '') + '.pdf', { returnPromise: true });
    } catch {
      this.notifications.error('ADMIN.PDF.ERROR');
    } finally {
      this.busy.set(false);
    }
  }

  private loadFont(): Promise<string> {
    this.font ??= fetch(new URL('assets/fonts/amiri/Amiri-Regular.ttf', this.document.baseURI))
      .then(async (response) => {
        if (!response.ok) throw new Error('Unable to load PDF font.');
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary);
      })
      .catch((error) => {
        this.font = undefined;
        throw error;
      });
    return this.font;
  }
}

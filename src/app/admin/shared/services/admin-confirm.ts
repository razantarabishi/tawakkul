import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';

export interface ConfirmRequest {
  readonly titleKey: string;
  readonly messageKey: string;
  readonly confirmKey: string;
  readonly cancelKey: string;
  readonly icon: string;
  /** "danger" for destructive actions (delete, discard), styled red. */
  readonly tone: 'danger' | 'primary';
}
interface PendingConfirm extends ConfirmRequest {
  readonly resolve: (confirmed: boolean) => void;
}

/**
 * Admin-wide confirmation modal (replaces window.confirm). Rendered once by
 * `app-admin-confirm-dialog` in the admin layout; callers await the answer.
 */
@Injectable()
export class AdminConfirm {
  private readonly document = inject(DOCUMENT);
  private trigger: HTMLElement | null = null;
  readonly pending = signal<PendingConfirm | null>(null);

  ask(request: ConfirmRequest): Promise<boolean> {
    this.pending()?.resolve(false);
    const active = this.document.activeElement;
    this.trigger = active instanceof HTMLElement ? active : null;
    return new Promise((resolve) => this.pending.set({ ...request, resolve }));
  }

  /** Confirms removing an item; the default message says it applies after saving. */
  delete(messageKey = 'ADMIN.CONFIRM.DELETE_MESSAGE'): Promise<boolean> {
    return this.ask({
      titleKey: 'ADMIN.CONFIRM.DELETE_TITLE',
      messageKey,
      confirmKey: 'ADMIN.CONFIRM.DELETE',
      cancelKey: 'ADMIN.CONFIRM.CANCEL',
      icon: 'pi-trash',
      tone: 'danger',
    });
  }

  /** Asks before leaving or discarding edits that were not saved or published. */
  leave(): Promise<boolean> {
    return this.ask({
      titleKey: 'ADMIN.CONFIRM.LEAVE_TITLE',
      messageKey: 'ADMIN.CONFIRM.LEAVE_MESSAGE',
      confirmKey: 'ADMIN.CONFIRM.LEAVE',
      cancelKey: 'ADMIN.CONFIRM.STAY',
      icon: 'pi-exclamation-triangle',
      tone: 'danger',
    });
  }

  answer(confirmed: boolean): void {
    const pending = this.pending();
    if (!pending) return;
    this.pending.set(null);
    pending.resolve(confirmed);
  }

  restoreFocus(): void {
    if (this.trigger?.isConnected) this.trigger.focus({ preventScroll: true });
    this.trigger = null;
  }
}

import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { AdminConfirm } from '../../services/admin-confirm';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Admin image row: thumbnail with a change (replace) button and an icon toolbar at the top
 * end (reorder, optimize, remove; removal is confirmed in a modal). Page-specific actions can be projected with
 * `imageCardAction`, and extra controls below the row with `imageCardFooter`.
 */
@Component({
  selector: 'app-admin-image-card',
  imports: [TranslatePipe],
  templateUrl: './image-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageCard {
  readonly url = input.required<string>();
  /** Already-translated title, e.g. "Image 1" or "Cover image". */
  readonly heading = input.required<string>();
  readonly alt = input('');
  readonly disabled = input(false);
  /** Shows progress on the thumbnail while this image is being replaced or optimized. */
  readonly busy = input(false);
  readonly movable = input(false);
  readonly first = input(false);
  readonly last = input(false);
  readonly optimizable = input(false);
  readonly optimized = input(false);
  readonly replaced = output<File>();
  readonly moved = output<-1 | 1>();
  readonly optimize = output();
  readonly remove = output();

  private readonly dialogs = inject(AdminConfirm);

  protected async askRemove(): Promise<void> {
    if (!this.disabled() && (await this.dialogs.delete())) this.remove.emit();
  }
  protected pick(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (file && !this.disabled()) this.replaced.emit(file);
  }
}

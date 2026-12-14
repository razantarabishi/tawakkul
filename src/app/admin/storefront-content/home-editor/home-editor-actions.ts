import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
@Component({
  selector: 'app-home-editor-actions',
  imports: [TranslatePipe],
  templateUrl: './home-editor-actions.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeEditorActions {
  readonly first = input(false);
  readonly reorderable = input(true);
  readonly last = input(false);
  readonly moved = output<number>();
  readonly removed = output<void>();
}

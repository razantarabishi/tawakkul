import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FormField } from '../form-fields/form-field';
import { FormFields } from '../form-fields/form-fields';

@Component({
  selector: 'app-table-search',
  imports: [FormFields, TranslatePipe],
  templateUrl: './table-search.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0 shrink-0 sm:flex-1' },
})
export class TableSearch {
  readonly fields = input<readonly FormField[]>([]);
  readonly label = input('FORM.SELECT_SEARCH');
  protected readonly expanded = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected open(): void {
    this.expanded.set(true);
    setTimeout(() => this.host.nativeElement.querySelector('input')?.focus());
  }
  protected close(): void {
    this.expanded.set(false);
    this.host.nativeElement.querySelector<HTMLButtonElement>('button')?.focus();
  }
}

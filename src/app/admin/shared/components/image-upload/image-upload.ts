import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormControl } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { startWith } from 'rxjs';
import { AdminMedia, AdminMediaError } from '../../services/admin-media';

@Component({
  selector: 'app-admin-image-upload',
  imports: [TranslatePipe],
  templateUrl: './image-upload.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageUpload {
  readonly control = input.required<FormControl<string>>();
  readonly fieldId = input.required<string>();
  readonly labelKey = input.required<string>();
  readonly disabled = input(false);
  readonly busy = output<boolean>();
  private readonly media = inject(AdminMedia);
  protected readonly uploading = signal(false);
  protected readonly imageUrl = signal('');
  protected readonly error = signal('');
  constructor() {
    effect((onCleanup) => {
      const control = this.control();
      const subscription = control.valueChanges
        .pipe(startWith(control.value))
        .subscribe((value) => this.imageUrl.set(value));
      onCleanup(() => subscription.unsubscribe());
    });
  }
  protected async upload(event: Event): Promise<void> {
    if (!(event.target instanceof HTMLInputElement) || this.disabled() || this.uploading()) return;
    const input = event.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.uploading.set(true);
    this.busy.emit(true);
    this.error.set('');
    try {
      const url = await this.media.upload(file);
      this.control().setValue(url);
      this.control().markAsDirty();
      this.control().markAsTouched();
    } catch (error) {
      this.error.set(
        'ADMIN.CATALOG.' + (error instanceof AdminMediaError ? error.key : 'UPLOAD_ERROR'),
      );
    } finally {
      this.uploading.set(false);
      this.busy.emit(false);
    }
  }
  protected remove(): void {
    if (this.disabled() || this.uploading()) return;
    this.control().setValue('');
    this.control().markAsDirty();
    this.error.set('');
  }
}

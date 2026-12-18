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
import { LanguageService } from '../../../../shared/services/language.service';
import { ImageCard } from '../image-card/image-card';

@Component({
  selector: 'app-admin-image-upload',
  imports: [TranslatePipe, ImageCard],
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
  protected readonly language = inject(LanguageService);
  protected readonly optimizing = signal(false);
  protected readonly optimizedUrl = signal('');
  protected readonly optimization = signal<{
    originalBytes: number;
    optimizedBytes: number;
  } | null>(null);
  protected canOptimize(): boolean {
    return this.media.canOptimize(this.imageUrl());
  }
  protected kilobytes(bytes: number): string {
    return this.language.formatInteger(Math.round(bytes / 1024));
  }
  protected async optimize(): Promise<void> {
    if (this.disabled() || this.uploading() || !this.canOptimize()) return;
    this.uploading.set(true);
    this.optimizing.set(true);
    this.busy.emit(true);
    this.error.set('');
    try {
      const result = await this.media.optimizeExisting(this.imageUrl());
      if (result.url !== this.imageUrl()) {
        this.control().setValue(result.url);
        this.control().markAsDirty();
      }
      this.optimizedUrl.set(result.url);
      this.optimization.set(result);
    } catch {
      this.error.set('ADMIN.CATALOG.OPTIMIZE_ERROR');
    } finally {
      this.uploading.set(false);
      this.optimizing.set(false);
      this.busy.emit(false);
    }
  }
  constructor() {
    effect((onCleanup) => {
      const control = this.control();
      const subscription = control.valueChanges
        .pipe(startWith(control.value))
        .subscribe((value) => this.imageUrl.set(value));
      onCleanup(() => subscription.unsubscribe());
    });
  }
  protected upload(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const input = event.target;
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.uploadFile(file);
  }
  /** Uploads a new image, or replaces the current one from the card's change button. */
  protected async uploadFile(file: File): Promise<void> {
    if (this.disabled() || this.uploading()) return;
    this.optimization.set(null);
    this.optimizedUrl.set('');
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
    this.optimization.set(null);
    this.optimizedUrl.set('');
  }
}

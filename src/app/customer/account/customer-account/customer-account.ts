import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { User } from '@supabase/supabase-js';
import { LanguageService } from '../../../shared/services/language.service';
import { AvatarUploadError, ProfileService } from '../profile.service';

@Component({
  selector: 'app-customer-account',
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe],
  templateUrl: './customer-account.html',
  providers: [ProfileService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerAccount {
  readonly user = input.required<User>();
  readonly signingOut = input(false);
  readonly signOutError = input('');
  readonly signOut = output<void>();
  private readonly service = inject(ProfileService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly language = inject(LanguageService);
  private readonly builder = inject(FormBuilder).nonNullable;
  private readonly firstNameInput = viewChild<ElementRef<HTMLInputElement>>('firstNameInput');
  private readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);
  protected readonly feedback = signal<'saved' | 'error' | null>(null);
  protected readonly avatarFailed = signal(false);
  protected readonly avatarUploading = signal(false);
  protected readonly avatarFeedback = signal('');
  protected readonly avatarUploadFailed = signal(false);
  private readonly profileUserId = computed(() => this.user().id);
  protected readonly profile = resource({
    params: () => this.profileUserId(),
    loader: ({ params, abortSignal }) => this.service.load(params, abortSignal),
  });
  protected readonly fullName = computed(() => {
    const profile = this.profile.hasValue() ? this.profile.value() : undefined;
    return [profile?.firstName, profile?.lastName].filter(Boolean).join(' ');
  });
  protected readonly initials = computed(() => {
    const profile = this.profile.hasValue() ? this.profile.value() : undefined;
    const initials = [profile?.firstName, profile?.lastName]
      .map((name) => name?.trim()[0] ?? '')
      .join('');
    return (initials || this.user().email?.[0] || '').toLocaleUpperCase(this.language.language());
  });
  protected readonly memberSince = computed(() => {
    const created = new Date(this.user().created_at);
    return Number.isNaN(created.getTime())
      ? ''
      : new Intl.DateTimeFormat(this.language.language(), {
          month: 'long',
          year: 'numeric',
        }).format(created);
  });
  protected readonly form = this.builder.group({
    firstName: ['', [Validators.required, Validators.maxLength(120), Validators.pattern(/\S/)]],
    lastName: ['', [Validators.required, Validators.maxLength(120), Validators.pattern(/\S/)]],
    phone: ['', Validators.maxLength(40)],
  });

  constructor() {
    effect(() => {
      this.profileUserId();
      this.form.reset();
      this.editing.set(false);
      this.feedback.set(null);
      this.avatarFailed.set(false);
      this.avatarFeedback.set('');
      this.avatarUploadFailed.set(false);
    });
  }

  protected invalid(field: keyof CustomerAccount['form']['controls']): boolean {
    const control = this.form.controls[field];
    return control.touched && control.invalid;
  }

  protected edit(): void {
    const profile = this.profile.value();
    if (!profile || this.saving() || this.avatarUploading()) return;
    this.form.reset({
      firstName: profile.firstName ?? '',
      lastName: profile.lastName ?? '',
      phone: profile.phone ?? '',
    });
    this.feedback.set(null);
    this.editing.set(true);
    afterNextRender(() => this.firstNameInput()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  protected cancel(): void {
    if (this.saving()) return;
    this.editing.set(false);
    this.feedback.set(null);
    afterNextRender(() => this.editButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async save(): Promise<void> {
    if (this.saving() || this.signingOut() || this.avatarUploading()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const userId = this.user().id;
    this.saving.set(true);
    this.feedback.set(null);
    try {
      const profile = await this.service.update(userId, this.form.getRawValue());
      if (this.destroyRef.destroyed || this.user().id !== userId) return;
      this.profile.set(profile);
      this.editing.set(false);
      this.feedback.set('saved');
      afterNextRender(() => this.editButton()?.nativeElement.focus(), { injector: this.injector });
    } catch {
      if (!this.destroyRef.destroyed && this.user().id === userId) this.feedback.set('error');
    } finally {
      this.saving.set(false);
    }
  }

  protected async uploadAvatar(event: Event): Promise<void> {
    if (!(event.target instanceof HTMLInputElement)) return;
    const file = event.target.files?.item(0);
    event.target.value = '';
    if (
      !file ||
      this.avatarUploading() ||
      this.saving() ||
      this.editing() ||
      this.signingOut() ||
      !this.profile.hasValue()
    )
      return;
    const current = this.profile.value();
    if (!current) return;
    const userId = this.user().id;
    this.avatarUploading.set(true);
    this.avatarFeedback.set('ACCOUNT.AVATAR_UPLOADING');
    this.avatarUploadFailed.set(false);
    try {
      const profile = await this.service.uploadAvatar(userId, file, current.avatarUrl);
      if (this.destroyRef.destroyed || this.user().id !== userId) return;
      this.profile.set(profile);
      this.avatarFailed.set(false);
      this.avatarFeedback.set('ACCOUNT.AVATAR_SAVED');
    } catch (error: unknown) {
      if (this.destroyRef.destroyed || this.user().id !== userId) return;
      this.avatarUploadFailed.set(true);
      const reason = error instanceof AvatarUploadError ? error.reason : 'upload';
      this.avatarFeedback.set(
        reason === 'type'
          ? 'ACCOUNT.AVATAR_TYPE_ERROR'
          : reason === 'size'
            ? 'ACCOUNT.AVATAR_SIZE_ERROR'
            : reason === 'invalid'
              ? 'ACCOUNT.AVATAR_INVALID_ERROR'
              : 'ACCOUNT.AVATAR_UPLOAD_ERROR',
      );
    } finally {
      this.avatarUploading.set(false);
    }
  }
}

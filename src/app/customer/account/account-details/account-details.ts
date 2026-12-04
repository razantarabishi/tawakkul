import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AccountState } from '../account-state';
import { ProfileService } from '../profile.service';
import { NotificationService } from '../../../shared/services/notification.service';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';

@Component({
  selector: 'app-account-details',
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe, FormFields],
  templateUrl: './account-details.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountDetails {
  protected readonly account = inject(AccountState);
  protected readonly profile = this.account.profile;
  protected readonly editing = this.account.editing;
  protected readonly saving = this.account.saving;
  protected readonly avatarUploading = this.account.avatarUploading;
  protected readonly signingOut = this.account.signingOut;
  private readonly notifications = inject(NotificationService);
  private readonly service = inject(ProfileService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly builder = inject(FormBuilder).nonNullable;
  private readonly profileFields = viewChild(FormFields);
  private readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');
  protected readonly form = this.builder.group({
    firstName: ['', [Validators.required, Validators.maxLength(120), Validators.pattern(/\S/)]],
    lastName: ['', [Validators.required, Validators.maxLength(120), Validators.pattern(/\S/)]],
    phone: ['', Validators.maxLength(40)],
  });
  protected readonly fields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'profile-first-name',
      labelKey: 'AUTH.FIRST_NAME',
      control: this.form.controls.firstName,
      autocomplete: 'given-name',
      maxLength: 120,
      errorKey: 'AUTH.VALIDATION.FIRST_NAME',
    },
    {
      kind: 'input',
      id: 'profile-last-name',
      labelKey: 'AUTH.LAST_NAME',
      control: this.form.controls.lastName,
      autocomplete: 'family-name',
      maxLength: 120,
      errorKey: 'AUTH.VALIDATION.LAST_NAME',
    },
    {
      kind: 'input',
      type: 'tel',
      id: 'profile-phone',
      labelKey: 'AUTH.PHONE',
      control: this.form.controls.phone,
      autocomplete: 'tel',
      maxLength: 40,
      direction: 'ltr',
      optional: true,
      errorKey: 'AUTH.VALIDATION.PHONE',
    },
  ];

  constructor() {
    this.destroyRef.onDestroy(() => this.editing.set(false));
  }

  protected edit(): void {
    const profile = this.profile.value();
    if (!profile || this.saving() || this.avatarUploading()) return;
    this.form.reset({
      firstName: profile.firstName ?? '',
      lastName: profile.lastName ?? '',
      phone: profile.phone ?? '',
    });
    this.editing.set(true);
    afterNextRender(() => this.profileFields()?.focus(), {
      injector: this.injector,
    });
  }

  protected cancel(): void {
    if (this.saving()) return;
    this.editing.set(false);
    afterNextRender(() => this.editButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async save(): Promise<void> {
    if (this.saving() || this.signingOut() || this.avatarUploading()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.profileFields()?.focusInvalid();
      return;
    }
    const userId = this.account.user()?.id;
    if (!userId) return;
    this.saving.set(true);
    this.form.disable();
    try {
      const profile = await this.service.update(userId, this.form.getRawValue());
      if (this.account.user()?.id !== userId) return;
      this.profile.set(profile);
      this.notifications.success('ACCOUNT.SAVED', { titleKey: 'ACCOUNT.SAVED_TITLE' });
      if (this.destroyRef.destroyed) return;
      this.editing.set(false);
      afterNextRender(() => this.editButton()?.nativeElement.focus(), { injector: this.injector });
    } catch {
      if (this.account.user()?.id === userId)
        this.notifications.error('ACCOUNT.SAVE_ERROR', { titleKey: 'ACCOUNT.SAVE_ERROR_TITLE' });
    } finally {
      this.form.enable();
      this.saving.set(false);
    }
  }
}

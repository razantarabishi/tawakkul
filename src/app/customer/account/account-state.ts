import { computed, inject, Injectable, resource, signal } from '@angular/core';
import { AuthService } from '../../core/services/auth';
import { ProfileService } from './profile.service';

// Provided by the account layout, so child navigation preserves the profile and photo.
@Injectable()
export class AccountState {
  readonly auth = inject(AuthService);
  private readonly service = inject(ProfileService);
  readonly user = this.auth.user;
  // Auth emits new user objects on tab focus/token refresh. Resource params must
  // depend on the stable identity, not directly on those changing objects.
  private readonly userId = computed(() => this.user()?.id);
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly signingOut = signal(false);
  readonly avatarUploading = signal(false);
  readonly profile = resource({
    params: () => this.userId(),
    loader: ({ params, abortSignal }) => this.service.load(params, abortSignal),
  });
  readonly busy = computed(() => this.saving() || this.avatarUploading());
}

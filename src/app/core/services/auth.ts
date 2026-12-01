import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { isAuthImplicitGrantRedirectError, Session } from '@supabase/supabase-js';
import { SupabaseService } from './supabase';

export interface CustomerRegistration {
  readonly email: string;
  readonly password: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly phone: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly client = inject(SupabaseService).client;
  private readonly currentSession = signal<Session | null>(null);
  readonly ready = signal(false);
  readonly user = computed(() => this.currentSession()?.user ?? null);

  constructor() {
    const { data } = this.client.auth.onAuthStateChange((_event, session) => {
      // Keep this callback synchronous: another Auth API call here can deadlock.
      this.currentSession.set(session);
      this.ready.set(true);
    });
    inject(DestroyRef).onDestroy(() => data.subscription.unsubscribe());
  }

  async signIn(email: string, password: string): Promise<void> {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async register(details: CustomerRegistration, emailRedirectTo: string): Promise<boolean> {
    const { data, error } = await this.client.auth.signUp({
      email: details.email,
      password: details.password,
      options: {
        emailRedirectTo,
        data: {
          first_name: details.firstName,
          last_name: details.lastName,
          phone: details.phone || null,
        },
      },
    });
    if (error) throw error;
    // Some projects return a session immediately. Registration still returns to
    // the credentials screen, as requested, rather than silently signing in.
    if (data.session) await this.signOut();
    return data.session === null;
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.auth.signOut({ scope: 'local' });
    if (error) throw error;
  }

  async completeEmailConfirmation(): Promise<'verified' | 'expired' | 'failed' | 'missing'> {
    // Auth events can arrive before URL callback processing has fully settled.
    // Await the SDK itself before deciding whether a confirmation session exists.
    const { error: initializationError } = await this.client.auth.initialize();
    if (initializationError) {
      const code = isAuthImplicitGrantRedirectError(initializationError)
        ? initializationError.details?.code
        : initializationError.code;
      return code === 'otp_expired' ? 'expired' : 'failed';
    }
    const { data, error } = await this.client.auth.getSession();
    if (error) return 'failed';
    if (!data.session?.user.email_confirmed_at) return 'missing';
    await this.signOut();
    return 'verified';
  }
}

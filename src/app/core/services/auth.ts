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

export class RoleAccessError extends Error {
  constructor() {
    super('Unable to verify account permissions.');
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly client = inject(SupabaseService).client;
  private readonly currentSession = signal<Session | null>(null);
  readonly ready = signal(false);
  readonly user = computed(() => this.currentSession()?.user ?? null);
  private sessionRevision = 0;
  private initialization: Promise<void> | null = null;
  private managerResult: { userId: string; allowed: boolean; validUntil: number } | null = null;
  private managerRequest: { revision: number; promise: Promise<boolean> } | null = null;

  constructor() {
    const { data } = this.client.auth.onAuthStateChange((event, session) => {
      // Keep this callback synchronous: another Auth API call here can deadlock.
      this.updateSession(session, event === 'USER_UPDATED' || event === 'SIGNED_OUT');
      this.ready.set(true);
    });
    inject(DestroyRef).onDestroy(() => data.subscription.unsubscribe());
  }

  async signIn(email: string, password: string): Promise<void> {
    this.invalidateManagerAccess();
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  hasManagerAccess(): Promise<boolean> {
    const session = this.currentSession();
    if (!session) return Promise.resolve(false);
    const cached = this.managerResult;
    if (cached?.userId === session.user.id && cached.validUntil > Date.now()) {
      return Promise.resolve(cached.allowed);
    }
    const revision = this.sessionRevision;
    if (this.managerRequest?.revision === revision) return this.managerRequest.promise;
    const promise = this.verifyManagerAccess(revision, session.user.id);
    this.managerRequest = { revision, promise };
    // Both completion paths clear only their own request. A refreshed session may
    // already have started another check while this one was waiting on the network.
    const clear = () => {
      if (this.managerRequest?.promise === promise) this.managerRequest = null;
    };
    void promise.then(clear, clear);
    return promise;
  }

  private async verifyManagerAccess(revision: number, userId: string): Promise<boolean> {
    // Validate the session with Auth, then read trusted assignments through RLS.
    // Never derive permissions from user metadata or browser storage.
    const {
      data: { user },
      error: authError,
    } = await this.client.auth.getUser();
    if (authError) throw new RoleAccessError();
    if (!user || user.id !== userId || this.user()?.id !== userId) return false;
    if (revision !== this.sessionRevision) return this.hasManagerAccess();
    const { data, error } = await this.client
      .from('user_roles')
      .select('roles!inner(name)')
      .eq('user_id', user.id)
      .returns<{ roles: { name: string } }[]>();
    if (error) throw new RoleAccessError();
    if (this.user()?.id !== userId) return false;
    if (revision !== this.sessionRevision) return this.hasManagerAccess();
    const allowed = data.some(({ roles }) => roles.name === 'manager');
    // This is a short-lived navigation optimization, never backend authorization.
    // No tokens or permissions are persisted; every RPC still checks trusted roles.
    this.managerResult = {
      userId,
      allowed,
      validUntil: Math.min(Date.now() + 30_000, (this.currentSession()?.expires_at ?? 0) * 1000),
    };
    return allowed;
  }

  async initialize(): Promise<void> {
    if (this.ready()) return;
    if (!this.initialization) this.initialization = this.initializeSession();
    const pending = this.initialization;
    try {
      await pending;
    } finally {
      if (this.initialization === pending) this.initialization = null;
    }
  }

  private async initializeSession(): Promise<void> {
    const revision = this.sessionRevision;
    const { data, error } = await this.client.auth.getSession();
    if (error) throw error;
    // An auth event observed while awaiting getSession is newer than this read.
    if (revision === this.sessionRevision) this.updateSession(data.session);
    this.ready.set(true);
  }

  private updateSession(session: Session | null, forceInvalidate = false): void {
    const previous = this.currentSession();
    if (
      forceInvalidate ||
      previous?.access_token !== session?.access_token ||
      previous?.user.id !== session?.user.id
    ) {
      this.invalidateManagerAccess();
    }
    this.currentSession.set(session);
  }

  private invalidateManagerAccess(): void {
    this.sessionRevision++;
    this.managerResult = null;
    this.managerRequest = null;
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
    this.invalidateManagerAccess();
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

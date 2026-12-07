import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { DashboardSnapshot, parseDashboard } from './dashboard.model';

@Injectable()
export class DashboardService {
  private readonly client = inject(SupabaseService).client;

  async load(days: number, signal: AbortSignal): Promise<DashboardSnapshot> {
    const { data, error } = await this.client
      .rpc('get_admin_dashboard', { p_days: days })
      .abortSignal(signal);
    if (error) throw new Error('Unable to load dashboard.');
    const value: unknown = data;
    return parseDashboard(value);
  }
}

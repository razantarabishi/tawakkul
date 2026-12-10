import { inject, Injectable } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase';
import { Country, parseCountry, parsePhoneCountry, PhoneCountry } from '../models/country';

@Injectable()
export class CountriesService {
  private readonly client = inject(SupabaseService).client;
  async activeCountries(signal: AbortSignal): Promise<Country[]> {
    const { data, error } = await this.client
      .from('countries')
      .select('iso_code,name')
      .eq('is_active', true)
      .order('name')
      .abortSignal(signal)
      .returns<unknown[]>();
    if (error) throw new Error('Unable to load countries.');
    return (data ?? []).map(parseCountry);
  }
  async phoneCountries(signal: AbortSignal): Promise<PhoneCountry[]> {
    const { data, error } = await this.client
      .from('countries')
      .select('iso_code,name,dial_code,flag_url')
      .eq('is_active', true)
      .not('dial_code', 'is', null)
      .order('name')
      .abortSignal(signal)
      .returns<unknown[]>();
    if (error) throw new Error('Unable to load countries.');
    return (data ?? []).map(parsePhoneCountry);
  }
}

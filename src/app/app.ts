import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { inject, OnInit } from '@angular/core';
import { SupabaseService } from './core/services/supabase';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  protected readonly title = signal('tawakkul');
  private readonly supabase = inject(SupabaseService);

async ngOnInit(): Promise<void> {
  const { data, error } = await this.supabase.client
    .from('categories')
    .select('*')
    .limit(5);

  if (error) {
    console.error('Supabase error:', error.message);
  } else {
    console.log('Supabase connected successfully');
    console.log('Categories:', data);
  }
}
}

import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SupabaseService } from './core/services/supabase';
import { NotificationToast } from './shared/components/notification-toast/notification-toast';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, NotificationToast],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements OnInit {
  protected readonly title = signal('tawakkul');
  private readonly supabase = inject(SupabaseService);

  async ngOnInit(): Promise<void> {
    const { data, error } = await this.supabase.client.from('categories').select('*').limit(5);

    if (error) {
      console.error('Supabase error:', error.message);
    } else {
      console.log('Supabase connected successfully');
      console.log('Categories:', data);
    }
  }
}

import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../services/language.service';
import { NewsletterForm } from '../newsletter-form/newsletter-form';

export interface FooterLink {
  label: string;
  route?: string;
  queryParams?: Readonly<Record<string, readonly string[]>>;
}

export interface FooterSocialLink {
  label: string;
  icon: 'instagram' | 'whatsapp';
  url?: string;
  /** Translation key of a message pre-filled in the chat (WhatsApp). */
  messageKey?: string;
}

@Component({
  selector: 'app-footer',
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, NewsletterForm],
  templateUrl: './footer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Footer {
  readonly brand = input.required<{
    nameKey: string;
    home: string;
  }>();
  readonly tagline = input.required<string>();
  readonly supportingLine = input.required<string>();
  readonly email = input.required<string>();
  readonly shopLinks = input.required<readonly FooterLink[]>();
  readonly careLinks = input.required<readonly FooterLink[]>();
  readonly aboutLinks = input.required<readonly FooterLink[]>();
  readonly legalLinks = input.required<readonly FooterLink[]>();
  readonly socialLinks = input<readonly FooterSocialLink[]>([]);

  private readonly languageService = inject(LanguageService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  protected readonly year = computed(() =>
    this.languageService.formatInteger(new Date().getFullYear()),
  );

  protected socialUrl(url: string, message: string | null): string {
    return message ? `${url}?text=${encodeURIComponent(message)}` : url;
  }

  /**
   * The logo always glides back to the top of the page. On another page it then opens home;
   * new-tab clicks (modifier keys, middle button) keep the browser's default behaviour.
   */
  protected goHome(event: MouseEvent): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const home = this.router.parseUrl(this.brand().home);
    const onHome = this.router.isActive(home, {
      paths: 'exact',
      queryParams: 'ignored',
      fragment: 'ignored',
      matrixParams: 'ignored',
    });
    const view = this.document.defaultView;
    const navigate = () => {
      if (!onHome) void this.router.navigateByUrl(home);
    };
    if (!view || view.scrollY <= 0) {
      navigate();
      return;
    }
    const reduceMotion = view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      view.scrollTo({ top: 0 });
      navigate();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(fallback);
      view.removeEventListener('scrollend', finish);
      navigate();
    };
    // "scrollend" marks the end of the glide; the timer covers browsers without it.
    const fallback = setTimeout(finish, 1200);
    view.addEventListener('scrollend', finish);
    view.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

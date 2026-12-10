import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ContactForm } from '../contact-form/contact-form';
import { SUPPORT_PAGE, SUPPORT_PAGES } from '../support-pages';
import { CARE_PAGES, CareText } from '../../../shared/models/customer-care';
import { CustomerCareService } from '../../../shared/services/customer-care.service';
import { LanguageService } from '../../../shared/services/language.service';
import { SizeGuidePage } from '../../size-guide/size-guide';

interface CareDisplayEntry {
  readonly id: string;
  readonly group: string;
  readonly title: string;
  readonly body: string;
}

@Component({
  selector: 'app-support-page',
  imports: [ContactForm, RouterLink, RouterLinkActive, TranslatePipe, SizeGuidePage],
  templateUrl: './support-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [CustomerCareService],
})
export class SupportPage {
  protected readonly page = inject(SUPPORT_PAGE);
  protected readonly links = Object.values(SUPPORT_PAGES);
  protected readonly contactRoute = SUPPORT_PAGES.contact.route;
  protected readonly shippingRoute = SUPPORT_PAGES.shipping.route;
  private readonly service = inject(CustomerCareService);
  protected readonly managed = CARE_PAGES.find((page) => page.route === this.page.route);
  protected readonly content = resource({
    params: () => this.managed?.key,
    loader: ({ params, abortSignal }) => this.service.load(params, abortSignal),
  });
  protected readonly sections = computed(() =>
    (this.content.hasValue() ? (this.content.value()?.content.entries ?? []) : [])
      .map((entry) => ({
        id: entry.id,
        group: this.localized(entry.group),
        title: this.localized(entry.title),
        body: this.localized(entry.body),
      }))
      .filter((entry) => entry.title.trim() && entry.body.trim()),
  );
  protected readonly groups = computed(() => {
    const groups = new Map<string, { title: string; entries: CareDisplayEntry[] }>();
    for (const entry of this.sections()) {
      const group = groups.get(entry.group) ?? { title: entry.group, entries: [] };
      group.entries.push(entry);
      groups.set(entry.group, group);
    }
    return [...groups.values()];
  });
  protected localized(value: CareText): string {
    return value[this.languageService.language()] || value.en || value.ar;
  }
  protected readonly eyebrow =
    this.page.kind === 'policy'
      ? 'SUPPORT.LEGAL'
      : this.page.kind === 'size'
        ? null
        : this.page.eyebrow;

  private readonly languageService = inject(LanguageService);
  protected number(value: number): string {
    return this.languageService
      .formatInteger(value)
      .padStart(2, this.languageService.formatInteger(0));
  }
  protected readonly sectionNumbers = computed(() =>
    Array.from(
      { length: this.page.kind === 'policy' ? this.page.sections.length : 0 },
      (_, index) =>
        this.languageService
          .formatInteger(index + 1)
          .padStart(2, this.languageService.formatInteger(0)),
    ),
  );
}

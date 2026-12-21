import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Dialog } from 'primeng/dialog';
import { TableModule } from 'primeng/table';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { FormFields } from '../../shared/components/form-fields/form-fields';
import { FormField } from '../../shared/components/form-fields/form-field';
import { TableSearch } from '../../shared/components/table-search/table-search';
import { Pagination, PaginationChange } from '../../shared/components/pagination/pagination';
import { LanguageService } from '../../shared/services/language.service';
import { NotificationService } from '../../shared/services/notification.service';
import { BilingualFields } from '../shared/components/bilingual-fields/bilingual-fields';
import { ImageUpload } from '../shared/components/image-upload/image-upload';
import { AdminConfirm } from '../shared/services/admin-confirm';
import {
  ActiveSubscriberCounts,
  CampaignAudience,
  CampaignDetails,
  NewsletterAdminService,
  NewsletterCampaign,
  NewsletterError,
  NewsletterSubscriber,
  SubscriberStatus,
} from './newsletter-admin.service';

const LINK_PATTERN = /^(https:\/\/[^\s<>"]+|\/(?!\/)[^\s<>"]*)$/;
const STATUSES: readonly SubscriberStatus[] = ['all', 'active', 'unsubscribed'];
const AUDIENCES: readonly CampaignAudience[] = ['all', 'en', 'ar'];
const PAGE_SIZES: readonly number[] = [10, 20, 50];
const STALL_AFTER = 5 * 60_000;

@Component({
  selector: 'app-newsletter',
  imports: [
    TranslatePipe,
    ReactiveFormsModule,
    Dialog,
    TableModule,
    FormFields,
    TableSearch,
    Pagination,
    BilingualFields,
    ImageUpload,
  ],
  providers: [NewsletterAdminService],
  templateUrl: './newsletter.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Newsletter {
  private readonly service = inject(NewsletterAdminService);
  private readonly notifications = inject(NotificationService);
  private readonly confirm = inject(AdminConfirm);
  private readonly document = inject(DOCUMENT);
  protected readonly language = inject(LanguageService);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly composeFields = viewChild<BilingualFields>('composeFields');
  private trigger: HTMLElement | null = null;

  // Subscribers
  private readonly search = new FormControl('', { nonNullable: true });
  private readonly status = new FormControl<string>('all', { nonNullable: true });
  protected readonly searchFields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'newsletter-search',
      control: this.search,
      labelKey: 'ADMIN.NEWSLETTER.SEARCH',
      placeholderKey: 'ADMIN.NEWSLETTER.SEARCH',
      type: 'search',
      maxLength: 120,
      hideLabel: true,
      icon: 'pi-search',
    },
  ];
  protected readonly statusFields: readonly FormField[] = [
    {
      kind: 'select',
      id: 'newsletter-status',
      control: this.status,
      labelKey: 'ADMIN.NEWSLETTER.STATUS',
      hideLabel: true,
      options: STATUSES.map((value) => ({
        value,
        label: 'ADMIN.NEWSLETTER.FILTER_' + value.toUpperCase(),
      })),
    },
  ];
  protected readonly query = signal<{
    search: string;
    status: SubscriberStatus;
    page: number;
    size: number;
  }>({ search: '', status: 'all', page: 1, size: 10 });
  protected readonly subscribers = resource({
    params: () => this.query(),
    loader: ({ params, abortSignal }) =>
      this.service.subscribers(params.search, params.status, params.page, params.size, abortSignal),
  });
  protected readonly subscriberRows = computed<NewsletterSubscriber[]>(() =>
    this.subscribers.hasValue() ? this.subscribers.value().items : [],
  );
  protected readonly subscriberTotal = signal(0);
  protected readonly active = signal<ActiveSubscriberCounts | null>(null);

  // Campaigns
  protected readonly campaignQuery = signal({ page: 1, size: 10 });
  protected readonly campaigns = resource({
    params: () => this.campaignQuery(),
    loader: ({ params, abortSignal }) =>
      this.service.campaigns(params.page, params.size, abortSignal),
  });
  protected readonly campaignRows = computed<NewsletterCampaign[]>(() =>
    this.campaigns.hasValue() ? this.campaigns.value().items : [],
  );
  protected readonly campaignTotal = signal(0);
  private readonly now = signal(Date.now());
  /** When a campaign was resent from this page, so it is not reported as stalled right away. */
  private readonly resentAt = signal<Readonly<Record<string, number>>>({});
  protected readonly resending = signal<string | null>(null);
  /** Campaigns still delivering; stalled ones are not polled (they need server attention). */
  private readonly sending = computed(() =>
    this.campaignRows().some((campaign) => this.pending(campaign) > 0 && !this.stalled(campaign)),
  );

  // Campaign details dialog
  protected readonly detailsId = signal<string | null>(null);
  protected readonly detailsQuery = signal({ page: 1, size: 10 });
  private detailsTrigger: HTMLElement | null = null;
  protected readonly details = resource({
    params: () => {
      const id = this.detailsId();
      return id ? { id, ...this.detailsQuery() } : undefined;
    },
    loader: ({ params, abortSignal }) =>
      this.service.campaign(params.id, params.page, params.size, abortSignal),
  });
  /** The list row of the open campaign: delivery counts and the Resend rule. */
  protected readonly detailsRow = computed(
    () => this.campaignRows().find((campaign) => campaign.id === this.detailsId()) ?? null,
  );
  /** Why delivery is not working, as a key under ADMIN.NEWSLETTER.SETUP_; null when it works. */
  protected readonly setupProblem = computed(() => {
    if (!this.details.hasValue()) return null;
    const setup = this.details.value().setup;
    if (!setup.activated) return 'NOT_ACTIVATED';
    if (!setup.scheduled) return 'NOT_SCHEDULED';
    const call = setup.lastCall;
    if (!call) return 'NO_CALL';
    if (!call.answered) return 'WAITING';
    if (call.timedOut || call.error) return 'NETWORK';
    if (call.statusCode === 401 || call.statusCode === 404 || call.statusCode === 503)
      return String(call.statusCode);
    return call.statusCode === 200 ? null : 'HTTP';
  });

  // Compose dialog
  protected readonly dialog = signal(false);
  protected readonly busy = signal(false);
  protected readonly uploading = signal(false);
  protected readonly error = signal('');
  private campaignId = '';
  protected readonly form = this.fb.group({
    audience: this.fb.control<string>('all'),
    subjectEn: ['', [Validators.required, Validators.maxLength(150)]],
    subjectAr: ['', [Validators.required, Validators.maxLength(150)]],
    bodyEn: ['', [Validators.required, Validators.maxLength(5000)]],
    bodyAr: ['', [Validators.required, Validators.maxLength(5000)]],
    ctaLabelEn: ['', Validators.maxLength(60)],
    ctaLabelAr: ['', Validators.maxLength(60)],
    ctaUrl: ['', [Validators.maxLength(2000), Validators.pattern(LINK_PATTERN)]],
    imageUrl: [''],
  });
  private readonly audienceValue = signal<CampaignAudience>('all');
  protected readonly recipients = computed(() => {
    const active = this.active();
    return active ? active[this.audienceValue()] : 0;
  });
  protected readonly audienceFields = computed<readonly FormField[]>(() => {
    const active = this.active();
    return [
      {
        kind: 'select',
        id: 'newsletter-audience',
        labelKey: 'ADMIN.NEWSLETTER.AUDIENCE',
        hintKey: 'ADMIN.NEWSLETTER.AUDIENCE_HINT',
        control: this.form.controls.audience,
        options: AUDIENCES.map((value) => ({
          value,
          label: 'ADMIN.NEWSLETTER.AUDIENCE_' + value.toUpperCase(),
          params: { count: this.language.formatInteger(active?.[value] ?? 0) },
        })),
      },
    ];
  });
  protected readonly contentFields = computed<readonly FormField[]>(() => {
    const audience = this.audienceValue();
    const controls = this.form.controls;
    const locales = (['en', 'ar'] as const).filter((l) => audience === 'all' || audience === l);
    return [
      ...locales.flatMap((l): FormField[] => {
        const suffix = l === 'en' ? 'En' : 'Ar';
        const direction = l === 'en' ? 'ltr' : 'rtl';
        return [
          {
            kind: 'input',
            id: 'newsletter-subject-' + l,
            labelKey: 'ADMIN.NEWSLETTER.SUBJECT',
            control: controls[`subject${suffix}`],
            maxLength: 150,
            direction,
          },
          {
            kind: 'textarea',
            id: 'newsletter-body-' + l,
            labelKey: 'ADMIN.NEWSLETTER.BODY',
            hintKey: 'ADMIN.NEWSLETTER.BODY_HINT',
            control: controls[`body${suffix}`],
            rows: 8,
            maxLength: 5000,
            direction,
          },
          {
            kind: 'input',
            id: 'newsletter-cta-label-' + l,
            labelKey: 'ADMIN.NEWSLETTER.CTA_LABEL',
            hintKey: 'ADMIN.NEWSLETTER.CTA_LABEL_HINT',
            control: controls[`ctaLabel${suffix}`],
            maxLength: 60,
            optional: true,
            direction,
          },
        ];
      }),
      {
        kind: 'input',
        id: 'newsletter-cta-url',
        labelKey: 'ADMIN.NEWSLETTER.CTA_URL',
        hintKey: 'ADMIN.NEWSLETTER.CTA_URL_HINT',
        errorKey: 'ADMIN.NEWSLETTER.CTA_URL_INVALID',
        control: controls.ctaUrl,
        type: 'text',
        maxLength: 2000,
        optional: true,
        direction: 'ltr',
        fullWidth: true,
      },
    ];
  });

  constructor() {
    effect(() => {
      if (this.subscribers.hasValue()) {
        this.subscriberTotal.set(this.subscribers.value().total);
        this.active.set(this.subscribers.value().active);
      }
    });
    effect(() => {
      if (this.campaigns.hasValue()) this.campaignTotal.set(this.campaigns.value().total);
    });
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) =>
        this.query.update((q) => ({ ...q, search: search.trim().slice(0, 120), page: 1 })),
      );
    this.status.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      const status = STATUSES.find((item) => item === value);
      if (status) this.query.update((q) => ({ ...q, status, page: 1 }));
    });
    this.form.controls.audience.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      const audience = AUDIENCES.find((item) => item === value);
      if (audience) this.applyAudience(audience);
    });
    // Delivery progress: refresh the history while a campaign is being sent and the tab is
    // visible. A campaign with no delivery after STALL_AFTER stops the polling.
    const interval = setInterval(() => {
      this.now.set(Date.now());
      if (
        this.sending() &&
        this.document.visibilityState === 'visible' &&
        !this.campaigns.isLoading()
      ) {
        this.campaigns.reload();
        if (this.detailsId() && !this.details.isLoading()) this.details.reload();
      }
    }, 15_000);
    inject(DestroyRef).onDestroy(() => clearInterval(interval));
  }

  /** Only the targeted languages are validated and sent. */
  private applyAudience(audience: CampaignAudience): void {
    this.audienceValue.set(audience);
    const controls = this.form.controls;
    for (const [locale, group] of [
      ['en', [controls.subjectEn, controls.bodyEn, controls.ctaLabelEn]],
      ['ar', [controls.subjectAr, controls.bodyAr, controls.ctaLabelAr]],
    ] as const) {
      const enabled = audience === 'all' || audience === locale;
      for (const control of group) {
        if (enabled && !this.busy()) control.enable({ emitEvent: false });
        else if (!enabled) control.disable({ emitEvent: false });
      }
    }
  }

  /** No email delivered or failed long after sending (or resending): the worker is not running. */
  protected stalled(campaign: NewsletterCampaign): boolean {
    const started = Math.max(Date.parse(campaign.createdAt), this.resentAt()[campaign.id] ?? 0);
    return (
      this.pending(campaign) > 0 &&
      campaign.sent + campaign.failed === 0 &&
      this.now() - started > STALL_AFTER
    );
  }
  /** Resend is offered for failed deliveries and for campaigns whose delivery never started. */
  protected canResend(campaign: NewsletterCampaign): boolean {
    return campaign.failed > 0 || this.stalled(campaign);
  }
  protected async resend(campaign: NewsletterCampaign): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.resending.set(campaign.id);
    try {
      const count = await this.service.resend(campaign.id);
      this.resentAt.update((times) => ({ ...times, [campaign.id]: Date.now() }));
      this.notifications.success('ADMIN.NEWSLETTER.RESENT', {
        params: { count: this.count(count) },
      });
      this.refreshCampaigns();
      if (this.detailsId() === campaign.id) this.details.reload();
    } catch (error) {
      const key = this.message(error);
      this.notifications.error(
        'ADMIN.NEWSLETTER.' + (key === 'NO_RECIPIENTS' ? 'NOTHING_TO_RESEND' : key),
      );
      this.refreshCampaigns();
    } finally {
      this.resending.set(null);
      this.busy.set(false);
    }
  }
  protected openDetails(campaign: NewsletterCampaign): void {
    if (this.detailsId() === campaign.id) return;
    const element = this.document.activeElement;
    this.detailsTrigger = element instanceof HTMLElement ? element : null;
    this.detailsQuery.set({ page: 1, size: 10 });
    this.detailsId.set(campaign.id);
  }
  protected closeDetails(): void {
    this.detailsId.set(null);
  }
  protected restoreDetailsFocus(): void {
    this.detailsTrigger?.focus({ preventScroll: true });
    this.detailsTrigger = null;
  }
  protected detailsPage(event: PaginationChange): void {
    if (!PAGE_SIZES.includes(event.pageSize)) return;
    this.detailsQuery.set({ page: event.page, size: event.pageSize });
  }
  protected refreshDetails(): void {
    this.refreshCampaigns();
    if (!this.details.isLoading()) this.details.reload();
  }
  protected detailsSubject(details: CampaignDetails): string {
    const lang = this.language.language();
    return (
      (details.content.find((item) => item.locale === lang) ?? details.content[0])?.subject ?? ''
    );
  }
  protected refreshCampaigns(): void {
    this.now.set(Date.now());
    if (!this.campaigns.isLoading()) this.campaigns.reload();
  }
  protected pending(campaign: NewsletterCampaign): number {
    return Math.max(0, campaign.recipients - campaign.sent - campaign.failed - campaign.cancelled);
  }
  protected subject(campaign: NewsletterCampaign): string {
    const lang = this.language.language();
    return campaign.subject[lang] || campaign.subject.en || campaign.subject.ar || '';
  }
  protected date(value: string | null): string {
    return value
      ? new Intl.DateTimeFormat(this.language.language(), {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(value))
      : '—';
  }
  protected count(value: number): string {
    return this.language.formatInteger(value);
  }
  protected message(error: unknown): string {
    return error instanceof NewsletterError ? error.key : 'REQUEST_ERROR';
  }

  protected subscriberPage(event: PaginationChange): void {
    if (!PAGE_SIZES.includes(event.pageSize)) return;
    this.query.update((q) => ({ ...q, page: event.page, size: event.pageSize }));
  }
  protected campaignPage(event: PaginationChange): void {
    if (!PAGE_SIZES.includes(event.pageSize)) return;
    this.campaignQuery.set({ page: event.page, size: event.pageSize });
  }

  protected async unsubscribe(subscriber: NewsletterSubscriber): Promise<void> {
    if (this.busy()) return;
    const confirmed = await this.confirm.ask({
      titleKey: 'ADMIN.NEWSLETTER.UNSUBSCRIBE_TITLE',
      messageKey: 'ADMIN.NEWSLETTER.UNSUBSCRIBE_MESSAGE',
      confirmKey: 'ADMIN.NEWSLETTER.UNSUBSCRIBE',
      cancelKey: 'ADMIN.CONFIRM.CANCEL',
      icon: 'pi-user-minus',
      tone: 'danger',
    });
    if (!confirmed) return;
    this.busy.set(true);
    try {
      await this.service.unsubscribe(subscriber.id);
      this.notifications.success('ADMIN.NEWSLETTER.UNSUBSCRIBED');
      this.subscribers.reload();
      this.campaigns.reload();
    } catch (error) {
      this.notifications.error('ADMIN.NEWSLETTER.' + this.message(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected open(): void {
    if (this.busy()) return;
    const element = this.document.activeElement;
    this.trigger = element instanceof HTMLElement ? element : null;
    this.campaignId = crypto.randomUUID();
    this.error.set('');
    this.form.reset();
    this.applyAudience('all');
    this.dialog.set(true);
  }
  protected close(): void {
    if (!this.busy() && !this.uploading()) this.dialog.set(false);
  }
  protected restoreFocus(): void {
    this.trigger?.focus({ preventScroll: true });
    this.trigger = null;
  }

  protected async send(): Promise<void> {
    if (this.busy() || this.uploading()) return;
    this.error.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.composeFields()?.focusInvalid();
      return;
    }
    const value = this.form.getRawValue();
    const audience = this.audienceValue();
    const locales = (['en', 'ar'] as const).filter((l) => audience === 'all' || audience === l);
    const ctaUrl = value.ctaUrl.trim();
    const labels = { en: value.ctaLabelEn.trim(), ar: value.ctaLabelAr.trim() };
    if (locales.some((l) => !!ctaUrl !== !!labels[l])) {
      this.error.set('CTA_INCOMPLETE');
      return;
    }
    if (this.recipients() === 0) {
      this.error.set('NO_RECIPIENTS');
      return;
    }
    const confirmed = await this.confirm.ask({
      titleKey: 'ADMIN.NEWSLETTER.SEND_TITLE',
      messageKey: 'ADMIN.NEWSLETTER.SEND_MESSAGE',
      confirmKey: 'ADMIN.NEWSLETTER.SEND',
      cancelKey: 'ADMIN.CONFIRM.CANCEL',
      icon: 'pi-send',
      tone: 'primary',
    });
    if (!confirmed) return;
    this.busy.set(true);
    this.form.disable({ emitEvent: false });
    try {
      const pick = (en: string, ar: string) => ({
        en: locales.includes('en') ? en.trim() : '',
        ar: locales.includes('ar') ? ar.trim() : '',
      });
      const recipients = await this.service.send({
        id: this.campaignId,
        audience,
        subject: pick(value.subjectEn, value.subjectAr),
        body: pick(value.bodyEn, value.bodyAr),
        ctaLabel: pick(labels.en, labels.ar),
        ctaUrl,
        imageUrl: value.imageUrl.trim(),
      });
      this.dialog.set(false);
      this.notifications.success('ADMIN.NEWSLETTER.QUEUED', {
        params: { count: this.count(recipients) },
      });
      this.campaignQuery.update((q) => ({ ...q, page: 1 }));
      this.campaigns.reload();
    } catch (error) {
      this.error.set(this.message(error));
    } finally {
      this.form.enable({ emitEvent: false });
      this.busy.set(false);
      this.applyAudience(this.audienceValue());
    }
  }
}

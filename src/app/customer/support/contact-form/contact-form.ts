import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { SupabaseService } from '../../../core/services/supabase';
import { SUPPORT_PAGES } from '../support-pages';
import { NotificationService } from '../../../shared/services/notification.service';
import { FormFields } from '../../../shared/components/form-fields/form-fields';
import { FormField } from '../../../shared/components/form-fields/form-field';

const TOPICS = ['order', 'sizing', 'shipping', 'product', 'other'] as const;
type ContactTopic = (typeof TOPICS)[number];

@Component({
  selector: 'app-contact-form',
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe, FormFields],
  templateUrl: './contact-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContactForm {
  private readonly builder = inject(FormBuilder).nonNullable;
  private readonly supabase = inject(SupabaseService);
  private readonly notifications = inject(NotificationService);

  private readonly formFields = viewChild(FormFields);
  protected readonly privacyRoute = SUPPORT_PAGES.privacy.route;
  protected readonly state = signal<'idle' | 'sending'>('idle');
  protected readonly form = this.builder.group({
    fullName: ['', [Validators.required, Validators.maxLength(120), Validators.pattern(/\S/)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    orderReference: ['', Validators.maxLength(100)],
    topic: this.builder.control<ContactTopic | ''>('', Validators.required),
    message: ['', [Validators.required, Validators.maxLength(4000), Validators.pattern(/\S/)]],
  });
  protected readonly fields: readonly FormField[] = [
    {
      kind: 'input',
      id: 'contact-name',
      labelKey: 'SUPPORT.CONTACT.FULL_NAME',
      control: this.form.controls.fullName,
      autocomplete: 'name',
      maxLength: 120,
      errorKey: 'SUPPORT.CONTACT.INVALID_NAME',
    },
    {
      kind: 'input',
      type: 'email',
      id: 'contact-email',
      labelKey: 'SUPPORT.CONTACT.EMAIL_ADDRESS',
      control: this.form.controls.email,
      autocomplete: 'email',
      maxLength: 254,
      direction: 'ltr',
      errorKey: 'SUPPORT.CONTACT.INVALID_EMAIL',
    },
    {
      kind: 'input',
      id: 'contact-order',
      labelKey: 'SUPPORT.CONTACT.ORDER_REFERENCE',
      control: this.form.controls.orderReference,
      maxLength: 100,
      optional: true,
      errorKey: 'SUPPORT.CONTACT.INVALID_ORDER',
    },
    {
      kind: 'select',
      id: 'contact-topic',
      labelKey: 'SUPPORT.CONTACT.TOPIC',
      control: this.form.controls.topic,
      placeholderKey: 'SUPPORT.CONTACT.SELECT_TOPIC',
      errorKey: 'SUPPORT.CONTACT.INVALID_TOPIC',
      options: TOPICS.map((topic) => ({ value: topic, label: `SUPPORT.CONTACT.TOPICS.${topic}` })),
    },
    {
      kind: 'textarea',
      id: 'contact-message',
      labelKey: 'SUPPORT.CONTACT.MESSAGE',
      control: this.form.controls.message,
      maxLength: 4000,
      rows: 4,
      fullWidth: true,
      errorKey: 'SUPPORT.CONTACT.INVALID_MESSAGE',
    },
  ];

  protected async submit(): Promise<void> {
    if (this.state() === 'sending') {
      return;
    }

    this.state.set('idle');
    this.form.markAllAsTouched();
    const { fullName, email, orderReference, topic, message } = this.form.getRawValue();
    if (this.form.invalid || !topic) {
      this.formFields()?.focusInvalid();
      return;
    }

    this.state.set('sending');
    this.form.disable();
    try {
      const { error } = await this.supabase.client.from('contact_messages').insert({
        full_name: fullName.trim(),
        email: email.trim(),
        order_reference: orderReference.trim() || null,
        topic,
        message: message.trim(),
      });

      if (error) {
        this.notifications.error('SUPPORT.CONTACT.ERROR');
      } else {
        this.form.reset();
        this.notifications.success('SUPPORT.CONTACT.SUCCESS');
      }
    } catch {
      this.notifications.error('SUPPORT.CONTACT.ERROR');
    } finally {
      this.form.enable();
      this.state.set('idle');
    }
  }
}

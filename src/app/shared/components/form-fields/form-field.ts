import { FormControl } from '@angular/forms';

interface FieldBase {
  /** Must be unique within the page; used by labels, help text and errors. */
  readonly id: string;
  readonly labelKey: string;
  readonly hintKey?: string;
  readonly errorKey?: string;
  readonly errorKeys?: Readonly<Record<string, string>>;
  readonly optional?: boolean;
  readonly fullWidth?: boolean;
  readonly direction?: 'ltr' | 'rtl';
}

export interface TextField extends FieldBase {
  readonly readOnly?: boolean;
  readonly kind: 'input';
  readonly control: FormControl<string>;
  readonly type?:
    'text' | 'email' | 'tel' | 'password' | 'url' | 'search' | 'date' | 'time' | 'datetime-local';
  readonly placeholderKey?: string;
  readonly autocomplete?: string;
  readonly maxLength?: number;
}

export interface TextareaField extends FieldBase {
  readonly readOnly?: boolean;
  readonly kind: 'textarea';
  readonly control: FormControl<string>;
  readonly placeholderKey?: string;
  readonly rows?: number;
  readonly maxLength?: number;
}

export interface SelectFieldOption {
  readonly value: string;
  /** A translation key, or already-localized text supplied by a data service. */
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectField extends FieldBase {
  readonly readOnly?: boolean;
  readonly kind: 'select';
  readonly control: FormControl<string>;
  readonly options: readonly SelectFieldOption[];
  readonly placeholderKey?: string;
  readonly filter?: boolean;
  readonly loading?: boolean;
}

export interface NumberField extends FieldBase {
  readonly readOnly?: boolean;
  readonly kind: 'number';
  readonly control: FormControl<number | null>;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number | 'any';
}

export interface CheckboxField extends FieldBase {
  readonly kind: 'checkbox';
  readonly control: FormControl<boolean>;
}

export type FormField = TextField | TextareaField | SelectField | NumberField | CheckboxField;

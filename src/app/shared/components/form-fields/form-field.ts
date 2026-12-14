import { FormControl } from '@angular/forms';

export type FormFieldSize = 'sm' | 'md' | 'lg';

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
  readonly size?: FormFieldSize;
  readonly hideLabel?: boolean;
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
  readonly icon?: string;
  readonly endText?: string;
  readonly passwordToggle?: boolean;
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
  readonly swatch?: string | null;
  readonly value: string;
  /** A translation key, or already-localized text supplied by a data service. */
  readonly label: string;
  readonly disabled?: boolean;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface SelectField extends FieldBase {
  readonly truncateSelection?: boolean;
  readonly actionLabelKey?: string;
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

export interface CheckboxGroupField extends FieldBase {
  readonly kind: 'checkbox-group';
  readonly control: FormControl<string[]>;
  readonly options: readonly SelectFieldOption[];
}

export interface FileField extends FieldBase {
  readonly kind: 'file';
  readonly control: FormControl<readonly File[]>;
  readonly accept?: string;
  readonly multiple?: boolean;
}

export type FormField =
  | TextField
  | TextareaField
  | SelectField
  | NumberField
  | CheckboxField
  | CheckboxGroupField
  | FileField;

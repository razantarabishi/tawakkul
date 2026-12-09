import { ChangeDetectionStrategy, Component, effect, input, output } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Dialog } from 'primeng/dialog';
import { MEASUREMENTS, Tailoring } from '../../../shared/models/tailoring';

@Component({
  selector: 'app-custom-size',
  imports: [Dialog, ReactiveFormsModule, TranslatePipe],
  templateUrl: './custom-size.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomSize {
  readonly initial = input<Tailoring | null>(null);
  readonly saved = output<Tailoring>();
  readonly closed = output<void>();
  readonly idPrefix = input.required<string>();
  protected readonly fields = MEASUREMENTS;
  protected readonly form = new FormGroup({
    height: new FormControl<number | null>(null),
    weight: new FormControl<number | null>(null),
    bust: new FormControl<number | null>(null),
    waist: new FormControl<number | null>(null),
    hips: new FormControl<number | null>(null),
    shoulder: new FormControl<number | null>(null),
    sleeve: new FormControl<number | null>(null),
    length: new FormControl<number | null>(null),
    notes: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(1000)] }),
  });
  constructor() {
    effect(() => this.open(this.initial()));
    for (const field of this.fields)
      this.form.controls[field.key].setValidators([
        Validators.required,
        Validators.min(field.min),
        Validators.max(field.max),
      ]);
  }
  open(value: Tailoring | null): void {
    this.form.reset({ ...value?.values, notes: value?.notes ?? '' });
  }
  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    const { height, weight, bust, waist, hips, shoulder, sleeve, length } = value;
    if (
      height === null ||
      weight === null ||
      bust === null ||
      waist === null ||
      hips === null ||
      shoulder === null ||
      sleeve === null ||
      length === null
    )
      return;
    this.saved.emit({
      values: { height, weight, bust, waist, hips, shoulder, sleeve, length },
      notes: value.notes.trim(),
    });
  }
}

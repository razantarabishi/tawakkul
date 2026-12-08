# Shared form fields

Import `FormFields` into a standalone customer or admin component. Keep the typed
reactive form and submission logic in that feature. Describe the fields once:

```ts
protected readonly form = inject(FormBuilder).nonNullable.group({
  firstName: ['', [Validators.required, Validators.maxLength(120)]],
});

protected readonly fields: readonly FormField[] = [
  {
    kind: 'input',
    id: 'profile-first-name',
    labelKey: 'AUTH.FIRST_NAME',
    control: this.form.controls.firstName,
    autocomplete: 'given-name',
    maxLength: 120,
    errorKey: 'AUTH.VALIDATION.FIRST_NAME',
  },
];
```

```html
<form [formGroup]="form" (ngSubmit)="save()">
  <app-form-fields [fields]="fields" />
  <button type="submit">{{ 'ACCOUNT.SAVE' | translate }}</button>
</form>
```

Set initial values with the existing `form.reset(values)` or `form.patchValue(values)`.
The renderer binds to those same controls; it does not copy form values or emit a
second form model. Use `form.getRawValue()` when submitting.

Supported `kind` values:

| Kind             | Control                        | Configuration                                                                                        |
| ---------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `input`          | `FormControl<string>`          | `type`: text, email, tel, password, url, search, date, time, datetime-local; autocomplete; maxLength |
| `textarea`       | `FormControl<string>`          | rows, maxLength                                                                                      |
| `select`         | `FormControl<string>`          | options, filter, loading; uses PrimeNG Select                                                        |
| `number`         | `FormControl<number \| null>`  | min, max, step; an empty numeric input is null                                                       |
| `checkbox`       | `FormControl<boolean>`         | boolean value, requiredTrue validation                                                               |
| `checkbox-group` | `FormControl<string[]>`        | options share the same array control; unavailable options remain disabled                            |
| `file`           | `FormControl<readonly File[]>` | accept, multiple; the renderer emits picked files through the control and clears the native input    |

Select options use unique string `value`s and a `label` containing a translation
key or server-localized text. Options refresh when the field configuration changes;
translation keys refresh with the selected language. Selects do not enable clearing,
so they keep string values rather than introducing null into non-nullable controls.
Option `params` supports translated interpolation, for example a localized day count.

Use `size="sm"`, `size="md"` (default), or `size="lg"` on the renderer. Individual
fields may override this with their own `size`. The feature controls the component's
width through its Tailwind container; control height and typography remain centralized.
Use `hideLabel: true` for table cells or compact filters: the accessible label remains.
Text fields can supply a PrimeIcon class through `icon`.

File controls are transient picker state, not image URLs or backend payloads. Subscribe
to their values in the feature to perform an upload; disable the control while busy,
then reset it to an empty array without emitting another upload. The shared renderer
never writes a file value into the native input.

## Shared pagination

`Pagination` in `../pagination/pagination` is independent of tables and data services.
Pass a one-based `page`, `pageSize`, `totalItems`, optional `pageSizeOptions`, and `loading`.
Its `pageChange` output returns `{ page, pageSize }`. The consuming component owns the
query, fetches data, and resets page to 1 when filters change. Keep the last known total
while loading a different page. Currently Products uses this component; other screens
can adopt the same API without importing Admin code.

All fields accept a unique page-wide `id`, `labelKey`, optional `hintKey`, `errorKey`,
`errorKeys` (validator-name to translation-key mapping), `optional`, `fullWidth`, and
`direction`. Text, textarea, numeric and select fields also accept `readOnly`.

The default layout is one column on mobile and two from the `sm` breakpoint.
Use `[columns]="1"` for a single column. Project feature-specific read-only content
inside `<app-form-fields>...</app-form-fields>` to place it after the configured fields.

Validators remain on the feature's controls. HTML constraints configure the input
UI and do not replace business validation. On submit, call `form.markAllAsTouched()`;
errors refresh in OnPush/zoneless mode. A `viewChild(FormFields)` exposes `focus()`
and `focusInvalid()` for edit and submit focus management. Validation errors remain
inline; action results use the shared notification service.

Disable controls with `form.disable()` during a request and restore them afterwards;
PrimeNG and native controls follow the reactive-form disabled state. Do not pass
duplicate `[value]`, `[disabled]`, `ngModel`, or `formControlName` bindings to the renderer.
For forms with permanently disabled controls, restore each control's original state
instead of enabling the entire form.

Specialized composites such as the existing international phone selector and avatar
uploader keep their own feature behavior. Add another discriminated field kind when
a real feature needs it, rather than weakening the control types.

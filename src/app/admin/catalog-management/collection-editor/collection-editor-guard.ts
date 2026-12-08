import { CanDeactivateFn } from '@angular/router';
export const collectionEditorCanDeactivate: CanDeactivateFn<{ canLeave(): boolean }> = (
  component,
) => component.canLeave();

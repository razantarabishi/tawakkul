import { CanDeactivateFn } from '@angular/router';
export const collectionEditorCanDeactivate: CanDeactivateFn<{ canLeave(): boolean | Promise<boolean> }> = (
  component,
) => component.canLeave();

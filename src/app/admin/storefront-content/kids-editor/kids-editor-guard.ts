import { CanDeactivateFn } from '@angular/router';
import type { KidsEditor } from './kids-editor';

export const kidsEditorCanDeactivate: CanDeactivateFn<KidsEditor> = (editor) => editor.canLeave();

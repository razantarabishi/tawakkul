import { CanDeactivateFn } from '@angular/router';
import type { CareEditor } from './care-editor';
export const careEditorCanDeactivate: CanDeactivateFn<CareEditor> = (editor) => editor.canLeave();

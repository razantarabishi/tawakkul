import { CanDeactivateFn } from '@angular/router';
import type { HomeEditor } from './home-editor';
export const homeEditorCanDeactivate: CanDeactivateFn<HomeEditor> = (editor) => editor.canLeave();

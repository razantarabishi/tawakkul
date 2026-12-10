import { CanDeactivateFn } from '@angular/router';
import type { StoryEditor } from './story-editor';
export const storyEditorCanDeactivate: CanDeactivateFn<StoryEditor> = (editor) => editor.canLeave();

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HomeSection } from '../home-content';

@Component({
  selector: 'app-home-heading',
  templateUrl: './home-heading.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeHeading {
  readonly section = input.required<HomeSection>();
  readonly scale = input<'normal' | 'large' | 'intro'>('normal');
  readonly dark = input(false);
}

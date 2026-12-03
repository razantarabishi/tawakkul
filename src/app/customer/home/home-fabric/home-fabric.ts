import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { HomeSection } from '../home-content';
import { HomeHeading } from '../home-heading/home-heading';
import { HomeImage } from '../home-image/home-image';
import { HomeAnnotatedImage } from '../home-annotated-image/home-annotated-image';

@Component({
  selector: 'app-home-fabric',
  imports: [HomeHeading, HomeImage, HomeAnnotatedImage],
  templateUrl: './home-fabric.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeFabric {
  readonly section = input.required<HomeSection>();
  protected readonly tiles = computed(() =>
    this.section().media.filter((image) => image.slot.startsWith('tile-')),
  );
  protected readonly figures = computed(() =>
    this.section().media.filter((image) => image.slot.startsWith('figure-')),
  );
}

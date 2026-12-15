import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { NotificationService } from '../../../shared/services/notification.service';
import { TranslatePipe } from '@ngx-translate/core';
import { Footer, FooterLink, FooterSocialLink } from '../../../shared/components/footer/footer';
import {
  Navbar,
  NavbarAction,
  NavbarGroup,
  NavbarLink,
} from '../../../shared/components/navbar/navbar';
import { CartState } from '../../cart/cart-state';
import { ShoppingBag } from '../../cart/shopping-bag/shopping-bag';
import { SearchOverlay } from '../../search/search-overlay';
import { SUPPORT_PAGES } from '../../support/support-pages';
import { WishlistState } from '../../wishlist/wishlist-state';
import { AuthService } from '../../../core/services/auth';
import { LanguageService } from '../../../shared/services/language.service';
import { CatalogService } from '../../catalog/catalog.service';
import { CatalogCategory } from '../../catalog/catalog';
import { categoryRoute } from '../../catalog/category-navigation';

const NEW_ARRIVALS = { label: 'NAVBAR.NEW_ARRIVALS', route: '/new-arrivals' };
const KIDS = { label: 'NAVBAR.KIDS', route: '/kids' };
const OUR_STORY = { label: 'NAVBAR.OUR_STORY', route: '/our-story' };
const SIZE_GUIDE = SUPPORT_PAGES.size;

@Component({
  selector: 'app-customer-layout',
  imports: [Footer, Navbar, RouterOutlet, SearchOverlay, ShoppingBag, TranslatePipe],
  templateUrl: './customer-layout.html',
  providers: [CatalogService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerLayout {
  private readonly bag = inject(CartState);
  private readonly wishlist = inject(WishlistState);
  protected readonly auth = inject(AuthService);
  protected readonly signingOut = signal(false);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationService);
  protected async signOut(): Promise<void> {
    if (this.signingOut()) return;
    this.signingOut.set(true);
    try {
      await this.auth.signOut();
      this.notifications.success('AUTH.SIGNED_OUT');
      await this.router.navigate(['/login'], { replaceUrl: true });
    } catch {
      this.notifications.error('AUTH.ERRORS.SIGN_OUT');
    } finally {
      this.signingOut.set(false);
    }
  }
  private readonly language = inject(LanguageService);
  private readonly catalogService = inject(CatalogService);
  protected readonly navigationPromos = resource({
    params: () => this.language.language(),
    loader: ({ params, abortSignal }) => this.catalogService.navigation(params, abortSignal),
  });
  private readonly shoppingBag = viewChild.required(ShoppingBag);
  private readonly searchOverlay = viewChild.required(SearchOverlay);
  private readonly collections = resource({
    params: () => this.language.language(),
    loader: ({ params, abortSignal }) => this.catalogService.collections(params, abortSignal),
  });
  private readonly categories = resource({
    loader: ({ abortSignal }) => this.catalogService.categories(abortSignal),
  });
  private categoryLink(
    category: CatalogCategory,
    categories: readonly CatalogCategory[],
    ancestors: readonly string[] = [],
  ): NavbarLink {
    const path = [...ancestors, category.id];
    const children = categories
      .filter((child) => child.parentId === category.id && !path.includes(child.id))
      .map((child) => this.categoryLink(child, categories, path));
    return {
      label: category.name,
      route: categoryRoute(category, categories),
      children,
    };
  }
  private readonly womenLinks = computed<readonly NavbarLink[]>(() => [
    { label: 'NAVBAR.SHOP_ALL', route: '/shop' },
    ...(this.categories.hasValue() ? this.categories.value() : [])
      .filter((category) => category.parentId === null)
      .map((category) => this.categoryLink(category, this.categories.value() ?? [])),
  ]);
  protected readonly searchCollections = computed<readonly NavbarLink[]>(() =>
    (this.collections.hasValue() ? (this.collections.value()?.collections ?? []) : [])
      .filter((collection) => collection.route.startsWith('/collections/'))
      .slice(0, 4)
      .map((collection) => ({ label: collection.title, route: collection.route })),
  );

  protected readonly brand = {
    nameKey: 'COMMON.BRAND_NAME',
    home: '/',
  };

  protected readonly navigation = computed<readonly (NavbarLink | NavbarGroup)[]>(() => [
    NEW_ARRIVALS,
    {
      label: 'NAVBAR.WOMEN',
      sections: [
        {
          label: 'NAVBAR.WOMEN',
          links: [
            ...this.womenLinks(),
            ...(this.categories.isLoading()
              ? [{ label: 'CATALOG.LOADING' }]
              : this.categories.error()
                ? [{ label: 'CATALOG.ERROR' }]
                : []),
          ],
        },
        {
          label: 'NAVBAR.DISCOVER',
          links: [
            NEW_ARRIVALS,
            { label: 'NAVBAR.TAWAKKUL_SET', route: '/product/tawakkul-set' },
            { label: 'NAVBAR.ALL_COLLECTIONS', route: '/collections' },
            SIZE_GUIDE,
          ],
        },
      ],
    },
    KIDS,
    OUR_STORY,
  ]);

  protected readonly actions = computed<readonly NavbarAction[]>(() => [
    {
      label: 'NAVBAR.SEARCH',
      icon: 'search',
      opensDialog: true,
      onSelect: (trigger) => this.searchOverlay().open(trigger),
    },
    {
      label: this.auth.user() ? 'AUTH.ACCOUNT' : 'COMMON.SIGN_IN',
      route: this.auth.user() ? '/account/details' : '/login',
      icon: 'account',
      inMobileMenu: true,
    },
    {
      label: 'COMMON.WISHLIST',
      route: '/account/wishlist',
      count: this.wishlist.count(),
      icon: 'heart',
      inMobileMenu: true,
    },
    {
      label: 'TAILOR.BAG',
      count: this.bag.count(),
      icon: 'bag',
      opensDialog: true,
      onSelect: (trigger) => this.shoppingBag().open(trigger),
    },
  ]);

  protected readonly website = { label: 'tawakkulmodest.com', url: 'https://tawakkulmodest.com/' };
  protected readonly shopLinks = computed<readonly FooterLink[]>(() => [
    NEW_ARRIVALS,
    ...this.womenLinks(),
    { label: 'NAVBAR.ALL_COLLECTIONS', route: '/collections' },
    KIDS,
  ]);
  protected readonly mobileSupportLinks: readonly NavbarLink[] = [
    SUPPORT_PAGES.contact,
    SUPPORT_PAGES.faq,
    SIZE_GUIDE,
    SUPPORT_PAGES.shipping,
  ];
  protected readonly careLinks = computed<readonly FooterLink[]>(() => [
    ...this.mobileSupportLinks,
    { label: 'FOOTER.TRACK_ORDER' },
    { label: 'FOOTER.MY_ACCOUNT', route: this.auth.user() ? '/account/details' : '/login' },
  ]);
  protected readonly aboutLinks: readonly FooterLink[] = [
    OUR_STORY,
    { label: 'FOOTER.CONNECTION', route: '/kids' },
  ];
  protected readonly legalLinks: readonly FooterLink[] = [
    SUPPORT_PAGES.privacy,
    SUPPORT_PAGES.terms,
    SUPPORT_PAGES.shipping,
    SUPPORT_PAGES.about,
  ];
  protected readonly socialLinks: readonly FooterSocialLink[] = [
    { label: 'FOOTER.INSTAGRAM', icon: 'instagram' },
    { label: 'FOOTER.TELEGRAM', icon: 'telegram' },
    { label: 'FOOTER.YOUTUBE', icon: 'youtube' },
  ];
}

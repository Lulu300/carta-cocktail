import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../components/ui/classNames';

export interface SectionNavItem {
  anchorId: string;
  label: string;
}

interface SectionNavProps {
  items: SectionNavItem[];
}

// A section is active while it crosses a band at 30-40 % of the viewport height,
// just below the sticky header and toolbar.
const ACTIVE_BAND_MARGIN = '-30% 0px -60% 0px';

// The list scrolls, so it clips whatever overflows it: the focus ring is drawn inside the
// link (a negative offset), where the scroll container cannot cut it.
const INNER_FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-[-2px]';

// On a phone the links fade out over the last rem of each edge, so a cut link reads as
// "more to scroll". The list overhangs the toolbar by that rem (-mx-4 px-4): links that are
// not scrolled sit past the fade, aligned with the search field. From sm, the list is
// centered, as on a printed menu.
const EDGE_FADE =
  'max-sm:-mx-4 max-sm:px-4 max-sm:[mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-1rem),transparent)] sm:mx-auto sm:w-max sm:max-w-full';

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Horizontal list of the menu sections: a click scrolls to one, the active one follows the
 * scroll and is underlined in brass.
 */
export default function SectionNav({ items }: SectionNavProps) {
  const { t } = useTranslation();
  const [observedId, setObservedId] = useState(items[0]?.anchorId);
  const listRef = useRef<HTMLUListElement>(null);
  // A search can remove the active section: fall back to the first one left.
  const activeId = items.some((item) => item.anchorId === observedId)
    ? observedId
    : items[0]?.anchorId;

  useEffect(() => {
    const targets = items
      .map((item) => document.getElementById(item.anchorId))
      .filter((element): element is HTMLElement => element !== null);
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const topmost = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (topmost) setObservedId(topmost.target.id);
      },
      { rootMargin: ACTIVE_BAND_MARGIN },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [items]);

  // Keep the active link visible on a narrow screen. Scrolling the list itself
  // (not scrollIntoView) leaves a running page scroll untouched.
  useEffect(() => {
    const list = listRef.current;
    const link = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !link) return;
    list.scrollLeft = link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2;
  }, [activeId]);

  const scrollToSection = (anchorId: string) => {
    setObservedId(anchorId);
    document.getElementById(anchorId)?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  return (
    <nav aria-label={t('public.sectionNav')} className="mt-3 border-b border-line">
      {/* -mb-px: the brass line of the active link covers the rule of the nav */}
      <ul
        ref={listRef}
        className={cx(
          'flex gap-3 sm:gap-5 -mb-px overflow-x-auto scroll-smooth motion-reduce:scroll-auto [scrollbar-width:none]',
          EDGE_FADE,
        )}
      >
        {items.map((item) => {
          const isActive = item.anchorId === activeId;
          return (
            <li key={item.anchorId} className="shrink-0">
              <button
                type="button"
                onClick={() => scrollToSection(item.anchorId)}
                aria-current={isActive ? 'true' : undefined}
                className={cx(
                  'border-b-2 px-1 py-2.5 text-sm whitespace-nowrap transition-colors',
                  INNER_FOCUS_RING,
                  isActive
                    ? 'border-accent text-fg font-semibold'
                    : 'border-transparent text-fg-muted font-medium hover:text-fg',
                )}
              >
                {item.label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

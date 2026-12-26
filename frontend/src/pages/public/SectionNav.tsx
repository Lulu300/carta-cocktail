import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface SectionNavItem {
  anchorId: string;
  label: string;
}

interface SectionNavProps {
  items: SectionNavItem[];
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
      // A section is active while it crosses a band at 30-40 % of the viewport height,
      // just below the sticky header and toolbar.
      { rootMargin: '-30% 0px -60% 0px' },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [items]);

  // Keep the active link visible and centered on a narrow screen, including when a late
  // font load or resize changes link or list dimensions. Scrolling the list itself (not
  // scrollIntoView) leaves a running page scroll untouched, and a guest's manual scroll
  // stops automatic recentering until the active section changes.
  useEffect(() => {
    const list = listRef.current;
    const link = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !link) return;

    const clamp = (value: number) =>
      Math.max(0, Math.min(value, list.scrollWidth - list.clientWidth));
    let target = -1;
    let settled = false;

    const center = () => {
      const next = clamp(link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2);
      if (next === target) return;
      target = next;
      list.scrollLeft = next;
      settled = Math.abs(list.scrollLeft - next) <= 1;
    };

    center();
    if (!window.ResizeObserver) return;

    const observer = new ResizeObserver(center);
    const stop = () => {
      observer.disconnect();
      list.removeEventListener('scroll', onScroll);
    };
    const onScroll = () => {
      const end = clamp(target);
      // Allow 1 px for browser scrollLeft rounding when checking programmatic arrival.
      if (Math.abs(list.scrollLeft - end) <= 1) {
        settled = true;
        target = end;
      } else if (settled) {
        stop();
      }
    };

    list.addEventListener('scroll', onScroll);
    [list, ...list.children].forEach((element) => observer.observe(element));
    return stop;
  }, [activeId]);

  const scrollToSection = (anchorId: string) => {
    setObservedId(anchorId);
    document.getElementById(anchorId)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  return (
    <nav aria-label={t('public.sectionNav')} className="mt-3 border-b border-line">
      {/*
        -mb-px: the brass line of the active link covers the rule of the nav.
        On a phone the links fade out over the last rem of each edge, so a cut link reads as
        "more to scroll". The list overhangs the toolbar by that rem (-mx-4 px-4): links that
        are not scrolled sit past the fade, aligned with the search field. From sm, the list is
        centered, as on a printed menu.
      */}
      <ul
        ref={listRef}
        className="flex gap-3 sm:gap-5 -mb-px overflow-x-auto scroll-smooth motion-reduce:scroll-auto [scrollbar-width:none] max-sm:-mx-4 max-sm:px-4 max-sm:[mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-1rem),transparent)] sm:mx-auto sm:w-max sm:max-w-full"
      >
        {items.map((item) => {
          const isActive = item.anchorId === activeId;
          return (
            <li key={item.anchorId} className="shrink-0">
              {/* The list scrolls and clips overflow: draw the focus ring inside the link. */}
              <button
                type="button"
                onClick={() => scrollToSection(item.anchorId)}
                aria-current={isActive ? 'true' : undefined}
                className={`border-b-2 px-1 py-2.5 text-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-[-2px] ${
                  isActive
                    ? 'border-accent text-fg font-semibold'
                    : 'border-transparent text-fg-muted font-medium hover:text-fg'
                }`}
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

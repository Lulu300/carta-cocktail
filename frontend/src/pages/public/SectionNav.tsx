import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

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
  const lockedIdRef = useRef<string | undefined>(undefined);
  const inFlightRef = useRef(false);
  // A search can remove the active section: fall back to the first one left.
  const activeId = items.some((item) => item.anchorId === observedId)
    ? observedId
    : items[0]?.anchorId;
  // Re-center and refresh ResizeObserver targets when search removes or restores sections.
  const itemKey = items.map((item) => item.anchorId).join('\0');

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

  // Keep the active link visible and centered on a narrow screen, including when a late
  // font load, resize, or search update changes link or list geometry. Scrolling the list
  // itself (not scrollIntoView) leaves a running page scroll untouched, and a guest's
  // manual horizontal scroll stops automatic recentering until the active section changes.
  useEffect(() => {
    if (lockedIdRef.current !== activeId) lockedIdRef.current = undefined;
    const list = listRef.current;
    const link = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !link || lockedIdRef.current === activeId) return;

    const clamp = (value: number) =>
      Math.max(0, Math.min(value, list.scrollWidth - list.clientWidth));
    // Allow 1 px for browser scrollLeft rounding when comparing against the programmed target.
    const isNear = (value: number) => Math.abs(list.scrollLeft - value) <= 1;
    const isHorizontal = (dx: number, dy: number) => Math.abs(dx) > Math.abs(dy);

    let target = -1;
    let manualGesture = false;
    let touchStart: Touch | undefined;

    const center = () => {
      const next = clamp(link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2);
      if (next === target) return;
      target = next;
      manualGesture = false;
      list.scrollLeft = next;
      // Keep inFlight set until arrival so rapid A->B->A smooth-scroll inertia cannot lock.
      if (!isNear(next)) inFlightRef.current = true;
    };

    center();
    if (!window.ResizeObserver) return;

    const isManuallyMoved = () =>
      (!inFlightRef.current || manualGesture) && !isNear(target) && !isNear(clamp(target));

    const onScroll = () => {
      const end = clamp(target);
      if (isNear(end)) {
        inFlightRef.current = false;
        target = end;
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (isHorizontal(event.deltaX, event.deltaY)) manualGesture = true;
    };
    const onTouchStart = (event: TouchEvent) => {
      touchStart = event.touches[0];
    };
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (
        touchStart &&
        touch &&
        isHorizontal(touch.clientX - touchStart.clientX, touch.clientY - touchStart.clientY)
      ) {
        manualGesture = true;
      }
    };
    const listeners = [
      ['scroll', onScroll],
      ['wheel', onWheel],
      ['touchstart', onTouchStart],
      ['touchmove', onTouchMove],
    ] as const;

    const stop = () => {
      observer.disconnect();
      for (const [type, fn] of listeners) list.removeEventListener(type, fn as EventListener);
    };
    const observer = new ResizeObserver(() => {
      if (isManuallyMoved()) {
        lockedIdRef.current = activeId;
        stop();
      } else {
        center();
      }
    });

    for (const [type, fn] of listeners) {
      list.addEventListener(type, fn as EventListener, { passive: true });
    }
    [list, ...list.children].forEach((element) => observer.observe(element));
    return () => {
      if (isManuallyMoved()) lockedIdRef.current = activeId;
      stop();
    };
  }, [activeId, itemKey]);

  const scrollToSection = (anchorId: string) => {
    setObservedId(anchorId);
    document.getElementById(anchorId)?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  return (
    <nav aria-label={t('public.sectionNav')} className="section-nav">
      <ul ref={listRef}>
        {items.map((item) => (
          <li key={item.anchorId}>
            <button
              type="button"
              onClick={() => scrollToSection(item.anchorId)}
              aria-current={item.anchorId === activeId ? 'true' : undefined}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

import { type RefObject, useEffect, useRef, useState } from 'react';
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
 * Keeps the active link visible and centered on an overflowing strip, including when a late
 * font load, resize, or search update changes link or list geometry. Scrolling the list
 * itself (not scrollIntoView) leaves a running page scroll untouched, and a guest's manual
 * horizontal scroll or focus shift stops automatic recentering until activeId changes.
 */
function useCenterActiveLink(
  listRef: RefObject<HTMLUListElement | null>,
  activeId: string | undefined,
  itemKey: string,
) {
  const lockedIdRef = useRef<string | undefined>(undefined);
  const inFlightRef = useRef(false);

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
    let touchX = NaN;
    let touchY = 0;

    const center = () => {
      const next = clamp(link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2);
      if (next === target) return;
      target = next;
      manualGesture = false;
      list.scrollLeft = next;
      // Keep inFlight set until arrival so inertia after a rapid A->B->A is not mistaken for a manual scroll.
      if (!isNear(next)) inFlightRef.current = true;
    };

    center();
    if (!window.ResizeObserver) return;

    const isManuallyMoved = () => (!inFlightRef.current || manualGesture) && !isNear(clamp(target));

    const listeners: [string, EventListener][] = [
      [
        'scroll',
        () => {
          const end = clamp(target);
          if (isNear(end)) {
            inFlightRef.current = false;
            target = end;
          }
        },
      ],
      [
        'wheel',
        (event) => {
          const wheel = event as WheelEvent;
          if (isHorizontal(wheel.deltaX, wheel.deltaY)) manualGesture = true;
        },
      ],
      [
        'focusin',
        (event) => {
          // Ignore focus landing on the active link itself (e.g. click or Enter) so only moving
          // keyboard focus to another link counts as a manual gesture during smooth scroll.
          if (event.target !== link) manualGesture = true;
        },
      ],
      [
        'touchstart',
        (event) => {
          // Copy coordinates rather than the Touch object: mobile WebKit can reuse it across events.
          const touch = (event as TouchEvent).touches[0];
          if (touch) {
            touchX = touch.clientX;
            touchY = touch.clientY;
          }
        },
      ],
      [
        'touchmove',
        (event) => {
          const touch = (event as TouchEvent).touches[0];
          if (touch && isHorizontal(touch.clientX - touchX, touch.clientY - touchY)) {
            manualGesture = true;
          }
        },
      ],
    ];

    const stop = () => {
      observer.disconnect();
      for (const [type, fn] of listeners) list.removeEventListener(type, fn);
    };
    const observer = new ResizeObserver(() => {
      if (isManuallyMoved()) {
        lockedIdRef.current = activeId;
        stop();
      } else {
        center();
      }
    });

    for (const [type, fn] of listeners) list.addEventListener(type, fn, { passive: true });
    [list, ...list.children].forEach((element) => observer.observe(element));
    return () => {
      if (isManuallyMoved()) lockedIdRef.current = activeId;
      stop();
    };
  }, [listRef, activeId, itemKey]);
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

  useCenterActiveLink(listRef, activeId, itemKey);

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

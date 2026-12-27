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

type DeferredSettle = [id: string, target: number, start: number, pastTarget: boolean];

/**
 * Keeps the active link visible and centered on an overflowing strip, including when a late
 * font load, resize, or search update changes link or list geometry. Scrolling the list
 * itself (not scrollIntoView) leaves a running page scroll untouched, and a confirmed manual
 * horizontal scroll or focus shift stops automatic recentering until activeId changes.
 */
function useCenterActiveLink(
  listRef: RefObject<HTMLUListElement | null>,
  activeId: string | undefined,
  itemKey: string,
) {
  const lockedIdRef = useRef<string | undefined>(undefined);
  const inFlightRef = useRef(false);
  const deferredRef = useRef<DeferredSettle | undefined>(undefined);

  useEffect(() => {
    if (lockedIdRef.current !== activeId) lockedIdRef.current = undefined;
    const deferred = deferredRef.current;
    deferredRef.current = undefined;
    const list = listRef.current;
    const link = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !link || lockedIdRef.current === activeId) return;

    const clamp = (value: number) =>
      Math.max(0, Math.min(value, list.scrollWidth - list.clientWidth));
    const desired = () => clamp(link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2);
    if (!window.ResizeObserver) {
      list.scrollLeft = desired();
      return;
    }

    // Allow 1 px for browser scrollLeft rounding when comparing against the programmed target.
    const isNear = (value: number) => Math.abs(list.scrollLeft - value) <= 1;

    let target = -1;
    let start = 0;
    let pastTarget = false;
    let manualGesture = false;
    let pendingResize = false;
    let frameId = 0;
    let lastScroll = -1;
    let stableFrames = 0;
    let touchX = NaN;
    let touchY = 0;

    // Track overshooting beyond the programmed range while unclamped so widening during
    // confirmation frames does not confuse a clamped manual scroll with target arrival.
    const notePosition = () => {
      if (clamp(target) === target) pastTarget = list.scrollLeft > Math.max(start, target) + 1;
    };

    // Wait for 1 initial read plus 3 consecutive unchanged animation frames (above observed
    // 1-frame deceleration repeats, no arbitrary timer, Safari 16 compatible).
    const tick = () => {
      notePosition();
      if (list.scrollLeft !== lastScroll) {
        lastScroll = list.scrollLeft;
        stableFrames = 0;
      } else if (++stableFrames >= 3) {
        frameId = 0;
        const end = clamp(target);
        if (isNear(end) && !(manualGesture && pastTarget && end < target - 1)) {
          inFlightRef.current = false;
          manualGesture = false;
          pastTarget = false;
          target = end;
          if (pendingResize) center();
        } else if (manualGesture) {
          lock();
        }
        return;
      }
      frameId = requestAnimationFrame(tick);
    };

    const watchSettle = () => {
      cancelAnimationFrame(frameId);
      lastScroll = -1;
      frameId = requestAnimationFrame(tick);
    };

    const center = () => {
      const next = desired();
      pendingResize = false;
      if (next === target) return;
      start = list.scrollLeft;
      pastTarget = false;
      target = next;
      manualGesture = false;
      list.scrollLeft = next;
      // Keep inFlight set until consecutive unchanged frames confirm arrival, so inertia
      // after a rapid A->B->A or a fleeting pass near target is not mistaken for a manual scroll.
      if (!isNear(next)) inFlightRef.current = true;
      if (inFlightRef.current) watchSettle();
    };

    const listeners: [string, EventListener][] = [
      [
        'scroll',
        () => {
          if (inFlightRef.current) {
            notePosition();
            watchSettle();
          } else if (isNear(clamp(target))) {
            target = clamp(target);
          } else {
            lock();
          }
        },
      ],
      [
        'wheel',
        (event) => {
          const { deltaX, deltaY } = event as WheelEvent;
          if (Math.abs(deltaX) > Math.abs(deltaY)) manualGesture = true;
        },
      ],
      [
        'focusin',
        (event) => {
          // Focus on another button signals potential navigation intent (keyboard, mouse or script);
          // ignore focus landing on the active link itself (e.g. click or Enter).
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
          if (touch && Math.abs(touch.clientX - touchX) > Math.abs(touch.clientY - touchY)) {
            manualGesture = true;
          }
        },
      ],
    ];

    const observer = new ResizeObserver(() => {
      if (inFlightRef.current) {
        if (manualGesture) {
          pendingResize = true;
          if (!frameId) watchSettle();
        } else {
          center();
        }
      } else if (isNear(clamp(target))) {
        center();
      } else {
        lock();
      }
    });

    const stop = () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      for (const [type, fn] of listeners) list.removeEventListener(type, fn);
    };

    const lock = () => {
      inFlightRef.current = false;
      lockedIdRef.current = activeId;
      stop();
    };

    if (deferred && deferred[0] === activeId) {
      [, target, start, pastTarget] = deferred;
      manualGesture = true;
      pendingResize = true;
      watchSettle();
    } else {
      center();
    }
    for (const [type, fn] of listeners) list.addEventListener(type, fn, { passive: true });
    [list, ...list.children].forEach((element) => observer.observe(element));
    return () => {
      if (inFlightRef.current && manualGesture && activeId) {
        deferredRef.current = [activeId, target, start, pastTarget];
      } else if (!inFlightRef.current && !isNear(clamp(target))) {
        lockedIdRef.current = activeId;
      }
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
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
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

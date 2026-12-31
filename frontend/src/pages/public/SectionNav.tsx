import { type RefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface SectionNavItem {
  anchorId: string;
  label: string;
}

interface SectionNavProps {
  items: SectionNavItem[];
}

interface TabDestination {
  button: HTMLButtonElement;
}

// A section is active while it crosses a band at 30-40 % of the viewport height,
// just below the sticky header and toolbar.
const ACTIVE_BAND_MARGIN = '-30% 0px -60% 0px';

/** Whether the section ends below the sticky bars, for which its scroll margin leaves room. */
function isBelowBars(id: string) {
  const section = document.getElementById(id);
  return (
    !!section &&
    section.getBoundingClientRect().bottom > parseFloat(getComputedStyle(section).scrollMarginTop)
  );
}

/**
 * Keeps the active link visible and centered on an overflowing strip, including when a late
 * font load, resize, or search update changes link or list geometry. Scrolling the list
 * itself (not scrollIntoView) leaves a running page scroll untouched, and a confirmed manual
 * horizontal scroll stops automatic recentering until the active section or Tab target changes.
 */
function useCenterActiveLink(
  refreshRef: RefObject<(() => void) | undefined>,
  activeId: string | undefined,
  navigation?: TabDestination,
) {
  const listRef = useRef<HTMLUListElement>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-current]');
    if (!active || !list) return;

    const clamp = (value: number) =>
      Math.max(0, Math.min(value, list.scrollWidth - list.clientWidth));
    const desired = () => {
      // Leaving the strip or filtering out the button drops its priority without
      // moving a manually positioned list on blur.
      const focused = navigation?.button;
      const link = focused === document.activeElement ? focused : active;
      const gap = list.clientWidth - link.offsetWidth;
      const left = link.offsetLeft - list.scrollLeft;
      // The active button still tracks its center. For another button, preserve a
      // native reveal unless a competing animation can still hide it.
      if (link !== active && !inFlightRef.current && left >= 0 && left <= gap)
        return list.scrollLeft;
      return clamp(link.offsetLeft - gap / 2);
    };

    // Allow 1 px for browser scrollLeft rounding when comparing against the programmed target.
    const isNear = (value: number) => Math.abs(list.scrollLeft - value) <= 1;

    let target = -1;
    let start = 0;
    let pastTarget = false;
    let manualGesture = false;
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
          target = end;
          // Replay any size change deferred by a gesture that did not stop the movement.
          center();
        } else if (manualGesture) {
          lock();
        }
        return;
      }
      frameId = requestAnimationFrame(tick);
    };

    const watchSettle = () => {
      lastScroll = -1;
      if (!frameId) frameId = requestAnimationFrame(tick);
    };

    const center = () => {
      const next = desired();
      if (next === target) return;
      start = list.scrollLeft;
      pastTarget = false;
      target = next;
      manualGesture = false;
      if (!navigation || inFlightRef.current || start !== next) list.scrollLeft = next;
      // Keep inFlight set until consecutive unchanged frames confirm arrival, so inertia
      // after a rapid A->B->A or a fleeting pass near target is not mistaken for a manual scroll.
      if (!isNear(next)) inFlightRef.current = true;
      if (inFlightRef.current) watchSettle();
    };

    const noteGesture = (x: number, y: number) => {
      if (Math.abs(x) > Math.abs(y)) manualGesture = true;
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
          const wheel = event as WheelEvent;
          noteGesture(wheel.deltaX, wheel.deltaY);
        },
      ],
      [
        'focusin',
        (event) => {
          // Focus on another button signals potential navigation intent (keyboard, mouse or script);
          // ignore focus landing on the active link itself (e.g. click or Enter).
          if (event.target !== active) manualGesture = true;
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
          if (touch) noteGesture(touch.clientX - touchX, touch.clientY - touchY);
        },
      ],
    ];

    const resize = () => {
      if (inFlightRef.current && manualGesture) {
        if (!frameId) watchSettle();
      } else if (target >= 0 && !inFlightRef.current && !isNear(clamp(target))) {
        lock();
      } else {
        center();
      }
    };

    let observer: ResizeObserver | undefined;
    const observe = () => {
      if (window.ResizeObserver) {
        observer?.disconnect();
        observer = new ResizeObserver(resize);
        for (const element of [list, ...list.children]) observer.observe(element);
      }
      // Filtering can shift the active link even without ResizeObserver.
      resize();
    };

    const stop = () => {
      refreshRef.current = undefined;
      cancelAnimationFrame(frameId);
      observer?.disconnect();
      for (const [type, fn] of listeners) list.removeEventListener(type, fn);
    };

    const lock = () => {
      inFlightRef.current = false;
      stop();
    };

    for (const [type, fn] of listeners) list.addEventListener(type, fn, { passive: true });
    refreshRef.current = observe;
    observe();
    return stop;
  }, [refreshRef, activeId, navigation]);
  return listRef;
}

/**
 * Horizontal list of the menu sections: a click scrolls to one, the active one follows the
 * scroll and is underlined in brass.
 */
export default function SectionNav({ items }: SectionNavProps) {
  const { t } = useTranslation();
  const ids: (string | undefined)[] = items.map((item) => item.anchorId);
  const [observedId, setObservedId] = useState(ids[0]);
  const [navigation, setNavigation] = useState<TabDestination>();
  const refreshRef = useRef<() => void>(undefined);
  const [readableId, setReadableId] = useState<string>();
  // Section further up that a click scrolls to, marked at once. While it is behind the bars, the
  // check for hidden sections pauses: the band alone moves the mark on the way.
  const destinationRef = useRef<string>(undefined);
  // With large text, the bars can cover the band and the section in it: skip to the first one
  // below them. A search can remove the active section: fall back to the first one left.
  const activeId = ids[Math.max(ids.indexOf(observedId), ids.indexOf(readableId), 0)];

  useEffect(() => {
    // Filtering can replace siblings without changing the destination. Retain the
    // current gesture and settling frames while refreshing the observed sizes.
    refreshRef.current?.();
    const markReadable = () => {
      destinationRef.current = undefined;
      setReadableId(items.find((item) => isBelowBars(item.anchorId))?.anchorId);
    };
    const updateReadable = () => {
      if (!destinationRef.current || isBelowBars(destinationRef.current)) markReadable();
    };
    const observer = new IntersectionObserver(
      (entries) => {
        updateReadable();
        const topmost = entries
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
          .find((entry) => entry.isIntersecting);
        if (topmost) setObservedId(topmost.target.id);
      },
      { rootMargin: ACTIVE_BAND_MARGIN },
    );
    for (const item of items) {
      const target = document.getElementById(item.anchorId);
      if (target) observer.observe(target);
    }
    // The band alone does not report a section that goes behind the bars.
    window.addEventListener('scroll', updateReadable, { passive: true });
    window.addEventListener('resize', updateReadable);
    // A scroll cut short never reaches its destination. Older browsers have no scrollend: there,
    // moving a finger, which stops the scroll, is enough.
    window.addEventListener('scrollend', markReadable);
    window.addEventListener('touchmove', markReadable, { passive: true });
    return () => {
      destinationRef.current = undefined;
      observer.disconnect();
      window.removeEventListener('scroll', updateReadable);
      window.removeEventListener('resize', updateReadable);
      window.removeEventListener('scrollend', markReadable);
      window.removeEventListener('touchmove', markReadable);
    };
  }, [items]);

  const listRef = useCenterActiveLink(refreshRef, activeId, navigation);

  const scrollToSection = (anchorId: string) => {
    setNavigation(undefined);
    setObservedId(anchorId);
    setReadableId(undefined);
    destinationRef.current = anchorId;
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
              onKeyUp={(event) => {
                // Tab keyup reaches the new button after the browser has handled focus.
                // Returning to the same button after leaving the strip is a new request.
                if (event.key === 'Tab') setNavigation({ button: event.currentTarget });
              }}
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

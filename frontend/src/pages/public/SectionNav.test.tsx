import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  IntersectionObserverMock,
  installIntersectionObserverMock,
} from '../../test/intersectionObserverMock';
import SectionNav from './SectionNav';

// Read from the disk: Vitest hands an imported stylesheet over empty (same pattern as theme.test.ts).
const stylesheet = readFileSync(join(import.meta.dirname, '../../index.css'), 'utf-8');

function readUtilityBlock(name: string): string {
  const start = stylesheet.indexOf(`@utility ${name} {`);
  if (start === -1) throw new Error(`No @utility ${name} block in index.css`);
  let depth = 0;
  for (let index = start; index < stylesheet.length; index += 1) {
    if (stylesheet[index] === '{') depth += 1;
    else if (stylesheet[index] === '}') {
      depth -= 1;
      if (depth === 0) return stylesheet.slice(start, index + 1);
    }
  }
  throw new Error(`Unclosed @utility ${name} block in index.css`);
}

const sectionNavCss = readUtilityBlock('section-nav');

class ResizeObserverMock {
  static instances: ResizeObserverMock[] = [];

  readonly observed: Element[] = [];
  readonly callback: ResizeObserverCallback;
  readonly disconnect = vi.fn();
  readonly unobserve = vi.fn();

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    ResizeObserverMock.instances.push(this);
  }

  observe(target: Element) {
    this.observed.push(target);
  }

  trigger() {
    if (this.disconnect.mock.calls.length > 0) return;
    this.callback([], this as unknown as ResizeObserver);
  }

  static latest(): ResizeObserverMock {
    return ResizeObserverMock.instances[ResizeObserverMock.instances.length - 1]!;
  }
}

function installResizeObserverMock() {
  ResizeObserverMock.instances = [];
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
}

function setLayout(
  element: HTMLElement,
  metrics: Partial<Record<'offsetLeft' | 'offsetWidth' | 'clientWidth' | 'scrollWidth', number>>,
) {
  for (const [key, value] of Object.entries(metrics)) {
    Object.defineProperty(element, key, { configurable: true, value });
  }
}

/**
 * Simulates CSS `scroll-behavior: smooth`, where assigning `scrollLeft` records the requested
 * target without jumping synchronously until frames arrive via `scroll` events.
 */
function installSmoothScrollStub(list: HTMLElement, initial = 0) {
  let current = initial;
  const targets: number[] = [];
  Object.defineProperty(list, 'scrollLeft', {
    configurable: true,
    get: () => current,
    set: (value: number) => {
      targets.push(value);
    },
  });
  return {
    targets,
    get current() {
      return current;
    },
    step(position: number) {
      current = position;
      fireEvent.scroll(list);
    },
  };
}

const items = [
  { anchorId: 'section-1', label: 'Classics' },
  { anchorId: 'section-2', label: 'Signatures' },
  { anchorId: 'section-3', label: 'Mocktails' },
];

function renderWithSections(navItems = items) {
  return render(
    <>
      <SectionNav items={navItems} />
      {items.map((item) => (
        <section key={item.anchorId} id={item.anchorId}>
          {item.label}
        </section>
      ))}
    </>,
  );
}

function link(label: string) {
  return screen.getByRole('button', { name: label });
}

function section(id: string) {
  return document.getElementById(id)!;
}

describe('SectionNav', () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    installIntersectionObserverMock();
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists the sections in a labelled navigation, the first one active', () => {
    renderWithSections();

    const nav = screen.getByRole('navigation', { name: 'Menu sections' });
    expect(nav).toBeInTheDocument();
    expect(nav).toHaveClass('section-nav');
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Classics',
      'Signatures',
      'Mocktails',
    ]);
    expect(link('Classics')).toHaveAttribute('aria-current', 'true');
    expect(link('Signatures')).not.toHaveAttribute('aria-current');
  });

  it('fades the links out at both edges on a phone, so a cut link shows the list scrolls', () => {
    renderWithSections();

    expect(screen.getByRole('navigation', { name: 'Menu sections' })).toHaveClass('section-nav');
    expect(sectionNavCss).toContain('position: relative;');
    expect(sectionNavCss).toContain('overflow-x: auto;');
    expect(sectionNavCss).toContain('scroll-behavior: smooth;');
    expect(sectionNavCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(sectionNavCss).toContain('scrollbar-width: none;');
    expect(sectionNavCss).toContain('@media not all and (min-width: 40rem)');
    expect(sectionNavCss).toContain('mask-image: linear-gradient(');
  });

  it('underlines the active section in brass, the others in the muted text color', () => {
    renderWithSections();

    expect(link('Classics')).toHaveAttribute('aria-current', 'true');
    expect(link('Signatures')).not.toHaveAttribute('aria-current');
    expect(sectionNavCss).toContain("&[aria-current='true']");
    expect(sectionNavCss).toContain('border-bottom-color: var(--color-accent);');
    expect(sectionNavCss).not.toContain('background');
    // Inside the link: the scrolling list would clip an outer ring to a vertical line
    expect(sectionNavCss).toContain('outline-offset: -2px;');
    expect(sectionNavCss).not.toContain('outline-offset: 2px');
  });

  it('scrolls to the section on click and marks it active', async () => {
    const user = userEvent.setup();
    renderWithSections();

    await user.click(link('Mocktails'));

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(scrollIntoView.mock.contexts[0]).toBe(section('section-3'));
    expect(link('Mocktails')).toHaveAttribute('aria-current', 'true');
  });

  it('jumps without animation when the user prefers reduced motion', async () => {
    vi.mocked(window.matchMedia).mockReturnValueOnce({ matches: true } as MediaQueryList);
    const user = userEvent.setup();
    renderWithSections();

    await user.click(link('Signatures'));

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
  });

  it('follows the section that crosses the top of the screen while scrolling', () => {
    renderWithSections();
    const observer = IntersectionObserverMock.latest();
    expect(observer.observed).toEqual([
      section('section-1'),
      section('section-2'),
      section('section-3'),
    ]);

    act(() =>
      observer.trigger([
        { target: section('section-1'), isIntersecting: false },
        { target: section('section-3'), isIntersecting: true, top: 400 },
        { target: section('section-2'), isIntersecting: true, top: 100 },
      ]),
    );

    expect(link('Signatures')).toHaveAttribute('aria-current', 'true');
    expect(link('Classics')).not.toHaveAttribute('aria-current');
  });

  it('keeps the active section when nothing crosses the band', () => {
    renderWithSections();

    act(() =>
      IntersectionObserverMock.latest().trigger([
        { target: section('section-1'), isIntersecting: false },
      ]),
    );

    expect(link('Classics')).toHaveAttribute('aria-current', 'true');
  });

  it('falls back to the first section left when a search removes the active one', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithSections();
    await user.click(link('Mocktails'));

    rerender(<SectionNav items={items.slice(0, 2)} />);

    expect(link('Classics')).toHaveAttribute('aria-current', 'true');
  });

  it('stops observing sections, resize and input listeners when unmounted', () => {
    installResizeObserverMock();
    const { unmount } = renderWithSections();
    const intersectionObserver = IntersectionObserverMock.latest();
    const resizeObserver = ResizeObserverMock.latest();
    const list = screen.getByRole('list');
    const removeListener = vi.spyOn(list, 'removeEventListener');

    unmount();

    expect(intersectionObserver.disconnect).toHaveBeenCalled();
    expect(resizeObserver.disconnect).toHaveBeenCalled();
    for (const type of ['scroll', 'wheel', 'focusin', 'touchstart', 'touchmove']) {
      expect(removeListener).toHaveBeenCalledWith(type, expect.any(Function));
    }
  });

  it('recenters the active link when its width grows after mount (e.g. late font load)', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();

    expect(resizeObserver.observed).toEqual([list, ...list.children]);

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 472 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(92);

    setLayout(list, { clientWidth: 320, scrollWidth: 704 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(94);
  });

  it('recenters when a sibling item widens and shifts the active link offsetLeft', async () => {
    installResizeObserverMock();
    const user = userEvent.setup();
    renderWithSections();
    await user.click(link('Signatures'));

    const list = screen.getByRole('list');
    const active = link('Signatures');
    const resizeObserver = ResizeObserverMock.latest();

    setLayout(list, { clientWidth: 320, scrollWidth: 600 });
    setLayout(active, { offsetLeft: 250, offsetWidth: 139 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(159.5);

    // Preceding section widens by 8 px; active link keeps the exact same width.
    setLayout(list, { clientWidth: 320, scrollWidth: 608 });
    setLayout(active, { offsetLeft: 258, offsetWidth: 139 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(167.5);
  });

  it('recenters when the list width changes after mount', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();

    setLayout(list, { clientWidth: 375, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(66.5);

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(94);
  });

  it('clamps the centered scroll position to [0, scrollWidth - clientWidth]', async () => {
    installResizeObserverMock();
    const user = userEvent.setup();
    renderWithSections();
    const list = screen.getByRole('list');

    // Left bound: short first link would ask for a negative scrollLeft.
    setLayout(list, { clientWidth: 320, scrollWidth: 500 });
    setLayout(link('Classics'), { offsetLeft: 16, offsetWidth: 70 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(list.scrollLeft).toBe(0);

    // Right bound: last link would ask past maxScroll (500 - 320 = 180).
    setLayout(link('Mocktails'), { offsetLeft: 420, offsetWidth: 80 });
    await user.click(link('Mocktails'));
    expect(list.scrollLeft).toBe(180);

    // No overflow: scrollWidth === clientWidth; browser clamps scrollLeft to 0 before ResizeObserver.
    setLayout(list, { clientWidth: 500, scrollWidth: 500 });
    list.scrollLeft = 0;
    act(() => ResizeObserverMock.latest().trigger());
    expect(list.scrollLeft).toBe(0);
  });

  it.each([
    ['right', 210],
    ['left', 20],
  ])(
    'preserves post-settle manual horizontal scroll to the %s without wheel or touch',
    (_direction, manualPosition) => {
      installResizeObserverMock();
      renderWithSections();
      const list = screen.getByRole('list');
      const active = link('Classics');
      const resizeObserver = ResizeObserverMock.latest();

      setLayout(list, { clientWidth: 320, scrollWidth: 700 });
      setLayout(active, { offsetLeft: 16, offsetWidth: 472 });
      act(() => resizeObserver.trigger());
      expect(list.scrollLeft).toBe(92);

      // Guest scrolls horizontally after settling (e.g. keyboard focus, scrollbar or assistive tool).
      list.scrollLeft = manualPosition;
      fireEvent.scroll(list);

      // Subsequent font load and viewport resize must lock and leave the guest position intact.
      setLayout(list, { clientWidth: 375, scrollWidth: 704 });
      setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
      act(() => resizeObserver.trigger());
      expect(resizeObserver.disconnect).toHaveBeenCalled();
      expect(list.scrollLeft).toBe(manualPosition);
    },
  );

  it('preserves an applied mid-flight horizontal wheel interruption across late font load and resize', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 903 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets.at(-1)).toBe(296);

    // Smooth scroll starts, then a horizontal wheel moves scrollLeft to 190 before reaching 296.
    smooth.step(20);
    fireEvent.wheel(list, { deltaX: -260, deltaY: 0 });
    smooth.step(190);

    // Late Inter arrival and non-clamping resize must not overwrite 190.
    setLayout(list, { clientWidth: 400, scrollWidth: 1700 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 955 });
    act(() => resizeObserver.trigger());
    expect(resizeObserver.disconnect).toHaveBeenCalled();
    expect(smooth.targets).toEqual([296]);
    expect(smooth.current).toBe(190);
  });

  it('does not inhibit recentering when a mid-flight horizontal wheel impulse is ignored by the engine', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 903 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets.at(-1)).toBe(296);

    // Engine fires wheel mid-flight but ignores it and finishes the programmatic smooth scroll at 296.
    smooth.step(13);
    fireEvent.wheel(list, { deltaX: 450, deltaY: 0 });
    smooth.step(296);

    // Late Inter arrival must still recenter to 322.
    setLayout(list, { clientWidth: 375, scrollWidth: 1700 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 955 });
    act(() => resizeObserver.trigger());
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();
    expect(smooth.targets.at(-1)).toBe(322);
  });

  it('distinguishes horizontal touch swipes from vertical touch swipes and vertical wheel', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 903 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets.at(-1)).toBe(296);

    // Vertical wheel and vertical touch swipe (with a reused/mutated Touch object) must not lock.
    smooth.step(40);
    fireEvent.wheel(list, { deltaX: 0, deltaY: 80 });
    fireEvent.touchMove(list, { touches: [{ clientX: 120, clientY: 50 }] });
    fireEvent.touchStart(list, { touches: [] });
    const verticalTouch = { clientX: 120, clientY: 200 };
    fireEvent.touchStart(list, { touches: [verticalTouch] });
    verticalTouch.clientX = 125;
    verticalTouch.clientY = 100;
    fireEvent.touchMove(list, { touches: [verticalTouch] });
    fireEvent.touchMove(list, { touches: [] });

    setLayout(list, { clientWidth: 375, scrollWidth: 1700 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 955 });
    act(() => resizeObserver.trigger());
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();
    expect(smooth.targets.at(-1)).toBe(322);

    // A horizontal touch swipe using one reused/mutated Touch object (Safari mobile) locks at 510.
    const horizontalTouch = { clientX: 260, clientY: 100 };
    fireEvent.touchStart(list, { touches: [horizontalTouch] });
    horizontalTouch.clientX = 120;
    horizontalTouch.clientY = 104;
    fireEvent.touchMove(list, { touches: [horizontalTouch] });
    smooth.step(510);

    setLayout(list, { clientWidth: 400, scrollWidth: 1700 });
    act(() => resizeObserver.trigger());
    expect(resizeObserver.disconnect).toHaveBeenCalled();
    expect(smooth.targets.at(-1)).toBe(322);
    expect(smooth.current).toBe(510);
  });

  it('preserves keyboard focus scroll during an in-flight animation, without locking when focus does not scroll', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 903 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets.at(-1)).toBe(296);

    // Focusing the active button itself (e.g. click or Enter) during an in-flight animation must
    // not lock recentering; focusing another visible button without moving the strip must not either.
    fireEvent.focusIn(link('Classics'));
    fireEvent.focusIn(link('Signatures'));
    smooth.step(296);
    setLayout(list, { clientWidth: 375, scrollWidth: 1700 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 955 });
    act(() => resizeObserver.trigger());
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();
    expect(smooth.targets.at(-1)).toBe(322);

    // Focusing the active link mid-flight (A-B-A click) does not lock even if resize fires mid-flight.
    smooth.step(305);
    fireEvent.focusIn(link('Classics'));
    setLayout(list, { clientWidth: 375, scrollWidth: 1710 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 965 });
    act(() => resizeObserver.trigger());
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();
    expect(smooth.targets.at(-1)).toBe(327);

    // Tabbing mid-flight to a far link scrolls the strip to 850: late resize must keep focus visible.
    smooth.step(310);
    fireEvent.focusIn(link('Mocktails'));
    smooth.step(850);
    setLayout(list, { clientWidth: 400, scrollWidth: 1710 });
    act(() => resizeObserver.trigger());
    expect(resizeObserver.disconnect).toHaveBeenCalled();
    expect(smooth.targets.at(-1)).toBe(327);
    expect(smooth.current).toBe(850);
  });

  it('ignores programmatic smooth-scroll frames (including 1 px rounding) and still recenters on resize', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 472 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets.at(-1)).toBe(92);

    // Intermediate smooth-scroll frames, ending with 1 px browser rounding overshoot (93 vs 92).
    for (const step of [25, 60, 93]) smooth.step(step);
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();

    // Late font arrival still recenters to 94.
    setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets.at(-1)).toBe(94);
  });

  it('ignores rapid A-B-A smooth-scroll inertia and still recenters on late font load', async () => {
    installResizeObserverMock();
    const user = userEvent.setup();
    renderWithSections();
    const list = screen.getByRole('list');
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 903 });
    setLayout(link('Signatures'), { offsetLeft: 950, offsetWidth: 150 });
    act(() => ResizeObserverMock.latest().trigger());
    smooth.step(296);

    // Switch A -> B (smooth scroll in flight), then immediately back to A while scrollLeft is still 296.
    await user.click(link('Signatures'));
    expect(smooth.targets.at(-1)).toBe(837.5);
    await user.click(link('Classics'));
    expect(smooth.targets.at(-1)).toBe(296);

    // Compositor commits a 2 px stale frame from B (298), then late Inter widens the link to 955.
    smooth.step(298);
    setLayout(list, { clientWidth: 375, scrollWidth: 1700 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 955 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smooth.targets.at(-1)).toBe(322);

    // Once 322 settles, a real post-settle manual scroll still locks recentering.
    smooth.step(322);
    smooth.step(180);
    setLayout(list, { clientWidth: 400, scrollWidth: 1700 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();
    expect(smooth.targets.at(-1)).toBe(322);
  });

  it('recenters when search removes and re-inserts a link before the active section and observes the re-inserted item', async () => {
    installResizeObserverMock();
    const user = userEvent.setup();
    const { rerender } = renderWithSections();
    await user.click(link('Signatures'));

    const list = screen.getByRole('list');
    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 260, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(list.scrollLeft).toBe(150);

    // Search removes Classics before Signatures; Signatures stays active with the same width.
    rerender(<SectionNav items={items.slice(1)} />);
    setLayout(list, { clientWidth: 320, scrollWidth: 540 });
    setLayout(link('Signatures'), { offsetLeft: 100, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(link('Signatures')).toHaveAttribute('aria-current', 'true');
    expect(list.scrollLeft).toBe(0);

    // Clearing search re-inserts Classics before Signatures and observes the new <li>.
    rerender(<SectionNav items={items} />);
    const restoredObserver = ResizeObserverMock.latest();
    expect(restoredObserver.observed).toEqual([list, ...list.children]);
    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 260, offsetWidth: 100 });
    act(() => restoredObserver.trigger());
    expect(list.scrollLeft).toBe(150);

    // A later width change on the re-inserted Classics item shifts Signatures again.
    setLayout(list, { clientWidth: 320, scrollWidth: 716 });
    setLayout(link('Signatures'), { offsetLeft: 276, offsetWidth: 100 });
    act(() => restoredObserver.trigger());
    expect(list.scrollLeft).toBe(166);
  });

  it('preserves manual scroll across search updates and item array identity changes while activeId stays the same', async () => {
    installResizeObserverMock();
    const user = userEvent.setup();
    const { rerender } = renderWithSections();
    await user.click(link('Signatures'));

    const list = screen.getByRole('list');
    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 260, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(list.scrollLeft).toBe(150);

    const observerBeforeTyping = ResizeObserverMock.latest();
    // Guest scrolls manually (without wheel or touch) after settling.
    list.scrollLeft = 240;
    fireEvent.scroll(list);

    // Typing a query that keeps the same section IDs (new array reference) keeps the observer and lock.
    rerender(<SectionNav items={items.map((item) => ({ ...item }))} />);
    expect(ResizeObserverMock.latest()).toBe(observerBeforeTyping);
    expect(list.scrollLeft).toBe(240);

    // Search removes Classics while Signatures stays active: manual position stays preserved.
    rerender(<SectionNav items={items.slice(1)} />);
    setLayout(list, { clientWidth: 320, scrollWidth: 600 });
    setLayout(link('Signatures'), { offsetLeft: 100, offsetWidth: 100 });
    expect(list.scrollLeft).toBe(240);

    // Switching active section unlocks automatic centering again.
    setLayout(link('Mocktails'), { offsetLeft: 220, offsetWidth: 100 });
    await user.click(link('Mocktails'));
    expect(list.scrollLeft).toBe(110);
  });

  it('does not treat browser scrollLeft clamping on viewport widening as a manual scroll', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();

    setLayout(list, { clientWidth: 320, scrollWidth: 500 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(94);

    // Viewport widens: maxScroll shrinks from 180 to 40, browser clamps scrollLeft to 40 and fires scroll.
    setLayout(list, { clientWidth: 460, scrollWidth: 500 });
    list.scrollLeft = 40;
    fireEvent.scroll(list);
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();

    // Viewport shrinks back to 320: active link recenters again.
    setLayout(list, { clientWidth: 320, scrollWidth: 500 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(94);
  });

  it('still centers the next active section on vertical scroll even after manual horizontal scroll', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const firstObserver = ResizeObserverMock.latest();

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Classics'), { offsetLeft: 16, offsetWidth: 472 });
    setLayout(link('Signatures'), { offsetLeft: 500, offsetWidth: 100 });
    act(() => firstObserver.trigger());
    expect(list.scrollLeft).toBe(92);

    // Guest scrolls horizontally while on Classics, then a resize triggers the lock.
    list.scrollLeft = 240;
    fireEvent.scroll(list);
    act(() => firstObserver.trigger());
    expect(firstObserver.disconnect).toHaveBeenCalled();
    expect(list.scrollLeft).toBe(240);

    // Vertical scroll brings Signatures into the active band.
    act(() =>
      IntersectionObserverMock.latest().trigger([
        { target: section('section-2'), isIntersecting: true, top: 100 },
      ]),
    );

    expect(link('Signatures')).toHaveAttribute('aria-current', 'true');
    // 500 - (320 - 100) / 2 = 390, clamped to maxScroll (700 - 320 = 380).
    expect(list.scrollLeft).toBe(380);
    expect(ResizeObserverMock.latest()).not.toBe(firstObserver);
  });

  it('avoids redundant scrollLeft writes when resize fires with unchanged dimensions', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();

    let currentScroll = 0;
    const setter = vi.fn((value: number) => {
      currentScroll = value;
    });
    Object.defineProperty(list, 'scrollLeft', {
      configurable: true,
      get: () => currentScroll,
      set: setter,
    });

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 472 });
    act(() => resizeObserver.trigger());
    expect(setter).toHaveBeenCalledTimes(1);
    expect(setter).toHaveBeenLastCalledWith(92);

    act(() => {
      resizeObserver.trigger();
      resizeObserver.trigger();
    });
    expect(setter).toHaveBeenCalledTimes(1);
  });

  it('still centers on mount and section change when ResizeObserver is unavailable', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const user = userEvent.setup();
    renderWithSections();
    const list = screen.getByRole('list');

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 260, offsetWidth: 100 });
    await user.click(link('Signatures'));

    expect(list.scrollLeft).toBe(150);
  });
});

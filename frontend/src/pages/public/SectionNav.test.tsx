import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readBraceBlock, readIndexStylesheet } from '../../test/cssBlock';
import {
  IntersectionObserverMock,
  installIntersectionObserverMock,
} from '../../test/intersectionObserverMock';
import SectionNav from './SectionNav';

const stylesheet = readIndexStylesheet();
const sectionNavCss = readBraceBlock(stylesheet, '@utility section-nav {');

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

function installFrameStub() {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  const request = vi.fn((callback: FrameRequestCallback) => {
    const id = nextId++;
    pending.set(id, callback);
    return id;
  });
  const cancel = vi.fn((id: number) => {
    pending.delete(id);
  });
  vi.stubGlobal('requestAnimationFrame', request);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  return {
    request,
    cancel,
    get pendingCount() {
      return pending.size;
    },
    flush(frames = 1) {
      for (let i = 0; i < frames; i += 1) {
        const batch = [...pending.entries()];
        pending.clear();
        for (const [, cb] of batch) cb(performance.now());
      }
    },
  };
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

function expectFullyVisible(list: HTMLElement, button: HTMLElement) {
  expect(button).toHaveFocus();
  const left = button.offsetLeft - list.scrollLeft;
  expect(left).toBeGreaterThanOrEqual(0);
  expect(left + button.offsetWidth).toBeLessThanOrEqual(list.clientWidth);
}

function renderOverflowingStrip() {
  installResizeObserverMock();
  const frames = installFrameStub();
  const view = renderWithSections();
  const list = screen.getByRole('list');
  const first = link('Classics');
  const second = link('Signatures');
  const third = link('Mocktails');
  setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
  setLayout(first, { offsetLeft: 32, offsetWidth: 903 });
  setLayout(second, { offsetLeft: 959, offsetWidth: 152 });
  setLayout(third, { offsetLeft: 1135, offsetWidth: 158 });
  return { ...view, frames, list, first, second, third, user: userEvent.setup() };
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

    const reducedMotionBlock = readBraceBlock(
      sectionNavCss,
      '@media (prefers-reduced-motion: reduce) {',
    );
    const mobileMaskBlock = readBraceBlock(
      sectionNavCss,
      '@media not all and (min-width: 40rem) {',
    );
    expect(screen.getByRole('navigation', { name: 'Menu sections' })).toHaveClass('section-nav');
    expect(sectionNavCss).toContain('position: relative;');
    expect(sectionNavCss).toContain('overflow-x: auto;');
    expect(sectionNavCss).toContain('scroll-behavior: smooth;');
    expect(reducedMotionBlock).toContain('scroll-behavior: auto;');
    expect(sectionNavCss).toContain('scrollbar-width: none;');
    expect(mobileMaskBlock).toContain('mask-image: linear-gradient(');
  });

  it('underlines the active section in brass, the others in the muted text color', () => {
    renderWithSections();

    expect(link('Classics')).toHaveAttribute('aria-current', 'true');
    expect(link('Signatures')).not.toHaveAttribute('aria-current');
    const buttonBlock = readBraceBlock(sectionNavCss, '& button {');
    const activeBlock = readBraceBlock(buttonBlock, "&[aria-current='true'] {");
    const focusBlock = readBraceBlock(buttonBlock, '&:focus-visible {');
    expect(buttonBlock).toContain('color: var(--color-fg-muted);');
    expect(buttonBlock).toContain('border-bottom: 2px solid transparent;');
    expect(activeBlock).toContain('border-bottom-color: var(--color-accent);');
    expect(activeBlock).toContain('color: var(--color-fg);');
    expect(sectionNavCss).not.toContain('background');
    // Inside the link: the scrolling list would clip an outer ring to a vertical line
    expect(focusBlock).toContain('outline-offset: -2px;');
    expect(focusBlock).not.toContain('outline-offset: 2px');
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

  it('stops observing sections, removes exact listener functions and cancels frames on section change and unmount', async () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    const user = userEvent.setup();
    const addListener = vi.spyOn(HTMLUListElement.prototype, 'addEventListener');
    const removeListener = vi.spyOn(HTMLUListElement.prototype, 'removeEventListener');
    const { unmount } = renderWithSections();
    const list = screen.getByRole('list');
    const firstResizeObserver = ResizeObserverMock.latest();
    const firstListeners = addListener.mock.calls.map(([type, fn]) => [type, fn] as const);
    expect(firstListeners.map(([type]) => type)).toEqual([
      'scroll',
      'wheel',
      'focusin',
      'touchstart',
      'touchmove',
    ]);

    // Start an in-flight smooth scroll so a rAF settle handle is active before switching sections.
    const smooth = installSmoothScrollStub(list, 0);
    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 903 });
    act(() => firstResizeObserver.trigger());
    expect(frames.pendingCount).toBe(1);

    addListener.mockClear();
    removeListener.mockClear();
    await user.click(link('Signatures'));

    expect(firstResizeObserver.disconnect).toHaveBeenCalled();
    expect(frames.cancel).toHaveBeenCalled();
    for (const [type, fn] of firstListeners) {
      expect(removeListener).toHaveBeenCalledWith(type, fn);
    }

    const secondResizeObserver = ResizeObserverMock.latest();
    const secondListeners = addListener.mock.calls.map(([type, fn]) => [type, fn] as const);
    const intersectionObserver = IntersectionObserverMock.latest();
    removeListener.mockClear();

    unmount();

    expect(intersectionObserver.disconnect).toHaveBeenCalled();
    expect(secondResizeObserver.disconnect).toHaveBeenCalled();
    expect(frames.pendingCount).toBe(0);
    for (const [type, fn] of secondListeners) {
      expect(removeListener).toHaveBeenCalledWith(type, fn);
    }
    expect(smooth.targets.length).toBeGreaterThan(0);
    addListener.mockRestore();
    removeListener.mockRestore();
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

  it('recenters a Tab destination that is also active when a sibling widens', async () => {
    const { user, list, first, second } = renderOverflowingStrip();
    await user.click(first);
    act(() =>
      IntersectionObserverMock.latest().trigger([
        { target: section('section-2'), isIntersecting: true },
      ]),
    );
    await user.tab();
    expectFullyVisible(list, second);
    expect(list.scrollLeft).toBe(847.5);

    setLayout(first, { offsetWidth: 911 });
    setLayout(second, { offsetLeft: 967 });
    setLayout(list, { scrollWidth: 1608 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(second).toHaveAttribute('aria-current', 'true');
    expectFullyVisible(list, second);
    expect(list.scrollLeft).toBe(855.5);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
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
    const frames = installFrameStub();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 903 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([296]);

    // Smooth scroll starts, then horizontal wheel moves past 296 (transiently passing 296) to 190.
    smooth.step(20);
    fireEvent.wheel(list, { deltaX: -260, deltaY: 0 });
    setLayout(list, { clientWidth: 400, scrollWidth: 1700 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 955 });
    act(() => resizeObserver.trigger());
    // Deferred while still moving: no write even when passing transiently through 296.
    smooth.step(296);
    frames.flush(1);
    expect(smooth.targets).toEqual([296]);
    smooth.step(190);
    frames.flush(4);

    // Settled off-target with manual gesture: locked with zero extra writes, even on a later resize.
    expect(resizeObserver.disconnect).toHaveBeenCalled();
    setLayout(list, { clientWidth: 420, scrollWidth: 1700 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([296]);
    expect(smooth.current).toBe(190);
  });

  it('replays recentering once when a mid-flight horizontal wheel has no durable effect and resize arrived in flight', () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 903 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([296]);

    // Wheel fires at 202, late Inter arrives BEFORE smooth scroll reaches 296, then scroll settles at 296.
    smooth.step(202);
    fireEvent.wheel(list, { deltaX: 450, deltaY: 0 });
    setLayout(list, { clientWidth: 375, scrollWidth: 1700 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 955 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([296]);
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();

    smooth.step(296);
    frames.flush(4);
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();
    expect(smooth.targets).toEqual([296, 322]);
  });

  it('distinguishes horizontal touch swipes from vertical touch swipes and vertical wheel, including mid-flight resize', () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 903 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([296]);

    // Vertical wheel and vertical touch swipe (with a reused/mutated Touch object) must not defer or lock.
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
    expect(smooth.targets).toEqual([296, 322]);

    // Mid-flight horizontal touch with no durable effect: resize arrives mid-flight, settles at 322 -> recenters.
    const ineffectiveTouch = { clientX: 260, clientY: 100 };
    fireEvent.touchStart(list, { touches: [ineffectiveTouch] });
    ineffectiveTouch.clientX = 140;
    ineffectiveTouch.clientY = 102;
    fireEvent.touchMove(list, { touches: [ineffectiveTouch] });
    setLayout(list, { clientWidth: 375, scrollWidth: 1710 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 965 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([296, 322]);
    smooth.step(322);
    frames.flush(4);
    expect(smooth.targets).toEqual([296, 322, 327]);

    // Applied horizontal touch swipe (passing transiently through 327 to 510) locks with zero extra writes.
    const horizontalTouch = { clientX: 260, clientY: 100 };
    fireEvent.touchStart(list, { touches: [horizontalTouch] });
    horizontalTouch.clientX = 120;
    horizontalTouch.clientY = 104;
    fireEvent.touchMove(list, { touches: [horizontalTouch] });
    setLayout(list, { clientWidth: 400, scrollWidth: 1710 });
    act(() => resizeObserver.trigger());
    smooth.step(327);
    frames.flush(1);
    smooth.step(510);
    frames.flush(4);

    expect(resizeObserver.disconnect).toHaveBeenCalled();
    expect(smooth.targets).toEqual([296, 322, 327]);
    expect(smooth.current).toBe(510);
  });

  it('keeps a visible Tab destination on screen when the running animation finishes', async () => {
    const { user, frames, list, third } = renderOverflowingStrip();
    act(() =>
      IntersectionObserverMock.latest().trigger([
        { target: section('section-3'), isIntersecting: true },
      ]),
    );
    const smooth = installSmoothScrollStub(list, 1003);
    await user.tab();
    await user.keyboard('{Enter}');
    act(() => ResizeObserverMock.latest().trigger());
    expect(smooth.targets.at(-1)).toBe(296);
    smooth.step(943);
    await user.tab();
    await user.tab();
    expectFullyVisible(list, third);

    smooth.step(smooth.targets.at(-1)!);
    frames.flush(8);
    expectFullyVisible(list, third);
    expect(frames.pendingCount).toBe(0);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('keeps the Tab destination visible when the active section changes after focus', async () => {
    const { user, list, first, second, third } = renderOverflowingStrip();
    const observer = IntersectionObserverMock.latest();
    await user.tab();
    await user.keyboard('{Enter}');
    await user.tab();
    await user.tab();
    // The browser has already revealed the focused button.
    list.scrollLeft = 1026;
    fireEvent.scroll(list);
    expectFullyVisible(list, third);
    for (const [id, active] of [
      ['section-2', second],
      ['section-1', first],
    ] as const) {
      act(() => observer.trigger([{ target: section(id), isIntersecting: true }]));
      expect(active).toHaveAttribute('aria-current', 'true');
      expectFullyVisible(list, third);
    }

    setLayout(third, { offsetLeft: 1240, offsetWidth: 170 });
    act(() => ResizeObserverMock.latest().trigger());
    expectFullyVisible(list, third);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('protects the current button reached with Shift+Tab, then follows the page after activation', async () => {
    const { user, list, first, second } = renderOverflowingStrip();
    const observer = IntersectionObserverMock.latest();
    act(() => observer.trigger([{ target: section('section-2'), isIntersecting: true }]));
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expectFullyVisible(list, second);
    act(() => observer.trigger([{ target: section('section-1'), isIntersecting: true }]));
    expect(first).toHaveAttribute('aria-current', 'true');
    expectFullyVisible(list, second);

    await user.keyboard('{Enter}');
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(list.scrollLeft).toBe(847.5);
    act(() => observer.trigger([{ target: section('section-1'), isIntersecting: true }]));
    expect(second).toHaveFocus();
    expect(list.scrollLeft).toBe(296);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('preserves a native reveal, then respects a later manual scroll on resize and blur', async () => {
    const { user, list, second, third } = renderOverflowingStrip();
    const smooth = installSmoothScrollStub(list, 1026);
    await user.tab({ shift: true });
    expectFullyVisible(list, third);
    expect(smooth.targets).toEqual([]);
    fireEvent.wheel(list, { deltaX: -600 });
    smooth.step(426);
    setLayout(third, { offsetLeft: 1198, offsetWidth: 170 });
    act(() => ResizeObserverMock.latest().trigger());
    await user.tab();
    expect(third).not.toHaveFocus();
    expect(smooth.targets).toEqual([]);
    expect(smooth.current).toBe(426);

    act(() =>
      IntersectionObserverMock.latest().trigger([
        { target: section('section-2'), isIntersecting: true },
      ]),
    );
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(smooth.targets).toEqual([847.5]);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('releases the Tab destination on exit and protects the same button on re-entry', async () => {
    const { user, list, third, first } = renderOverflowingStrip();
    await user.tab({ shift: true });
    expectFullyVisible(list, third);
    await user.tab();
    setLayout(first, { offsetLeft: 32, offsetWidth: 955 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(list.scrollLeft).toBe(322);
    await user.tab({ shift: true });
    expectFullyVisible(list, third);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('stops tracking a filtered-out Tab destination even if a new button uses its ID', async () => {
    const { user, list, third, rerender } = renderOverflowingStrip();
    await user.tab({ shift: true });
    expectFullyVisible(list, third);
    rerender(<SectionNav items={items.slice(0, 2)} />);
    expect(third).not.toBeInTheDocument();
    expect(list.scrollLeft).toBe(296);
    rerender(<SectionNav items={items} />);
    expect(link('Mocktails')).not.toBe(third);
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 955 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(list.scrollLeft).toBe(322);
  });

  it('retargets late font changes in flight and lets a later horizontal gesture win', async () => {
    const { user, list, third, frames } = renderOverflowingStrip();
    const smooth = installSmoothScrollStub(list);
    await user.tab({ shift: true });
    expect(smooth.targets).toEqual([1026.5]);
    smooth.step(870);
    setLayout(third, { offsetLeft: 1198, offsetWidth: 170 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smooth.targets).toEqual([1026.5, 1095.5]);
    fireEvent.wheel(list, { deltaX: -120 });
    smooth.step(750);
    frames.flush(4);
    act(() => ResizeObserverMock.latest().trigger());
    expect(smooth.current).toBe(750);
    expect(smooth.targets).toEqual([1026.5, 1095.5]);
    expect(frames.pendingCount).toBe(0);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('reveals an oversized Tab destination without ResizeObserver and centers on direct click', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const user = userEvent.setup();
    renderWithSections();
    const list = screen.getByRole('list');
    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 903 });
    setLayout(link('Signatures'), { offsetLeft: 959, offsetWidth: 152 });
    list.scrollLeft = 1003;
    await user.tab();
    expect(list.scrollLeft).toBe(296);
    await user.click(link('Signatures'));
    expect(list.scrollLeft).toBe(847.5);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('preserves focus scroll during an in-flight animation, without locking when focus does not scroll', () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 903 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([296]);

    // Focusing another visible button without moving the strip, with resize arriving mid-flight,
    // still recenters once the programmatic animation settles at 296.
    smooth.step(202);
    fireEvent.focusIn(link('Classics'));
    fireEvent.focusIn(link('Signatures'));
    setLayout(list, { clientWidth: 375, scrollWidth: 1700 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 955 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([296]);
    smooth.step(296);
    frames.flush(4);
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();
    expect(smooth.targets).toEqual([296, 322]);

    // Focusing the active link mid-flight (A-B-A click) does not defer or lock resize.
    smooth.step(305);
    fireEvent.focusIn(link('Classics'));
    setLayout(list, { clientWidth: 375, scrollWidth: 1710 });
    setLayout(active, { offsetLeft: 32, offsetWidth: 965 });
    act(() => resizeObserver.trigger());
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();
    expect(smooth.targets).toEqual([296, 322, 327]);

    // Tabbing mid-flight to a far link scrolls the strip (passing transiently through 327 to 850):
    // late resize must lock at 850 with zero extra writes.
    smooth.step(310);
    fireEvent.focusIn(link('Mocktails'));
    setLayout(list, { clientWidth: 400, scrollWidth: 1710 });
    act(() => resizeObserver.trigger());
    smooth.step(327);
    frames.flush(1);
    smooth.step(850);
    frames.flush(4);
    expect(resizeObserver.disconnect).toHaveBeenCalled();
    expect(smooth.targets).toEqual([296, 322, 327]);
    expect(smooth.current).toBe(850);
  });

  it('ignores programmatic smooth-scroll frames (including 1 px rounding) and still recenters on resize', () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 472 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([92]);

    // Slow compositor startup (3 unchanged frames off-target without a gesture) must not lock.
    frames.flush(4);
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();

    // Intermediate smooth-scroll frames, settling with 1 px browser rounding overshoot (93 vs 92).
    for (const step of [25, 60, 93]) smooth.step(step);
    frames.flush(4);
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();

    // Late font arrival still recenters to 94.
    setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
    act(() => resizeObserver.trigger());
    expect(smooth.targets).toEqual([92, 94]);
  });

  it('ignores fleeting 1 px passes and inertia (296->297->298 and 301->302->310), while locking real post-settle manual moves', async () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    const user = userEvent.setup();
    renderWithSections();
    const list = screen.getByRole('list');
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 903 });
    setLayout(link('Signatures'), { offsetLeft: 950, offsetWidth: 150 });
    act(() => ResizeObserverMock.latest().trigger());
    smooth.step(296);
    frames.flush(4);

    // Switch A -> B -> A: fleeting frame at 297 (within 1 px), then inertia frame at 298 + resize.
    await user.click(link('Signatures'));
    expect(smooth.targets.at(-1)).toBe(837.5);
    await user.click(link('Classics'));
    expect(smooth.targets.at(-1)).toBe(296);

    smooth.step(297);
    frames.flush(1);
    smooth.step(298);
    setLayout(list, { clientWidth: 375, scrollWidth: 1620 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 913 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smooth.targets.at(-1)).toBe(301);

    // Second A -> B -> A: fleeting 302 (within 1 px of 301) then 310 + immediate resize must still recenter to 322.
    smooth.step(301);
    frames.flush(4);
    await user.click(link('Signatures'));
    await user.click(link('Classics'));
    smooth.step(302);
    frames.flush(1);
    smooth.step(310);
    setLayout(list, { clientWidth: 375, scrollWidth: 1700 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 955 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smooth.targets.at(-1)).toBe(322);

    // Contrast: once 322 genuinely settles across unchanged frames, an anonymous manual scroll to 305 locks.
    smooth.step(322);
    frames.flush(4);
    smooth.step(305);
    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();
    setLayout(list, { clientWidth: 400, scrollWidth: 1700 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smooth.targets.at(-1)).toBe(322);
    expect(smooth.current).toBe(305);
  });

  it('clears inFlight after zero-event A-B-A return so a subsequent anonymous manual scroll still locks', async () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    const user = userEvent.setup();
    renderWithSections();
    const list = screen.getByRole('list');
    const smooth = installSmoothScrollStub(list, 0);

    setLayout(list, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 903 });
    setLayout(link('Signatures'), { offsetLeft: 950, offsetWidth: 150 });
    act(() => ResizeObserverMock.latest().trigger());
    smooth.step(296);
    frames.flush(4);

    // A -> B -> A while scrollLeft never leaves 296 (no scroll event fired on return).
    await user.click(link('Signatures'));
    await user.click(link('Classics'));
    frames.flush(4);

    // Anonymous manual move after settling must lock immediately.
    smooth.step(180);
    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();
    setLayout(list, { clientWidth: 400, scrollWidth: 1700 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 955 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smooth.targets.at(-1)).toBe(296);
    expect(smooth.current).toBe(180);
  });

  it.each([
    ['exact post-widening bound without wheel', 180, false],
    ['exact post-widening bound with wheel', 180, true],
    ['beyond post-widening bound without wheel', 240, false],
    ['beyond post-widening bound with wheel', 240, true],
  ])(
    'preserves confirmed manual scroll (%s) from the very first widening, across filtering, until active section changes',
    async (_label, manualPosition, withWheel) => {
      installResizeObserverMock();
      const user = userEvent.setup();
      const { rerender } = renderWithSections();
      await user.click(link('Signatures'));

      const list = screen.getByRole('list');
      setLayout(list, { clientWidth: 320, scrollWidth: 700 });
      setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
      act(() => ResizeObserverMock.latest().trigger());
      expect(list.scrollLeft).toBe(190);

      // Confirmed manual move under old geometry (320 px, maxScroll 380).
      if (withWheel) fireEvent.wheel(list, { deltaX: manualPosition - 190, deltaY: 0 });
      list.scrollLeft = manualPosition;
      fireEvent.scroll(list);

      // First widening to 520 px (new maxScroll = 180, new center = 90): browser clamps > 180 to 180.
      setLayout(list, { clientWidth: 520, scrollWidth: 700 });
      list.scrollLeft = Math.min(manualPosition, 180);
      fireEvent.scroll(list);
      act(() => ResizeObserverMock.latest().trigger());
      expect(list.scrollLeft).toBe(180);

      // Second resize and search filtering keeping Signatures active must not recenter to 90 or 170.
      setLayout(list, { clientWidth: 360, scrollWidth: 700 });
      act(() => ResizeObserverMock.latest().trigger());
      expect(list.scrollLeft).toBe(180);

      rerender(<SectionNav items={items.slice(1)} />);
      setLayout(list, { clientWidth: 360, scrollWidth: 540 });
      setLayout(link('Signatures'), { offsetLeft: 100, offsetWidth: 100 });
      expect(list.scrollLeft).toBe(180);

      // Switching to another active section unlocks centering.
      setLayout(link('Mocktails'), { offsetLeft: 340, offsetWidth: 100 });
      await user.click(link('Mocktails'));
      expect(list.scrollLeft).toBe(180);
      setLayout(link('Mocktails'), { offsetLeft: 260, offsetWidth: 100 });
      act(() => ResizeObserverMock.latest().trigger());
      expect(list.scrollLeft).toBe(130);
    },
  );

  it.each([
    ['without wheel intent', false],
    ['with wheel intent that did not move', true],
  ])(
    'still recenters on widening when only browser clamping occurs (%s)',
    async (_label, sendWheel) => {
      installResizeObserverMock();
      const user = userEvent.setup();
      renderWithSections();
      await user.click(link('Signatures'));

      const list = screen.getByRole('list');
      setLayout(list, { clientWidth: 320, scrollWidth: 700 });
      setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
      act(() => ResizeObserverMock.latest().trigger());
      expect(list.scrollLeft).toBe(190);

      if (sendWheel) fireEvent.wheel(list, { deltaX: 40, deltaY: 0 });

      // Viewport widens to 520 px: browser clamps 190 -> 180 and fires scroll, then ResizeObserver runs.
      setLayout(list, { clientWidth: 520, scrollWidth: 700 });
      list.scrollLeft = 180;
      fireEvent.scroll(list);
      expect(ResizeObserverMock.latest().disconnect).not.toHaveBeenCalled();

      act(() => ResizeObserverMock.latest().trigger());
      expect(list.scrollLeft).toBe(90);
    },
  );

  it('preserves a durable manual overshoot clamped by widening during confirmation frames, while recentering a non-durable impulse', async () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    const user = userEvent.setup();

    // Case 1A: in-flight 0 -> 190, durable wheel moves to 240, then widening 320 -> 520 clamps both 240 and 190 to 180.
    const viewA = renderWithSections();
    await user.click(link('Signatures'));
    const listA = screen.getByRole('list');
    const smoothA = installSmoothScrollStub(listA, 0);
    setLayout(listA, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smoothA.targets).toEqual([190]);

    fireEvent.wheel(listA, { deltaX: 120, deltaY: 0 });
    smoothA.step(240);
    frames.flush(1);
    setLayout(listA, { clientWidth: 520, scrollWidth: 700 });
    smoothA.step(180);
    act(() => ResizeObserverMock.latest().trigger());
    frames.flush(4);

    // Must lock at clamped 180 without overwriting to 90.
    expect(smoothA.targets).toEqual([190]);
    expect(smoothA.current).toBe(180);
    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();
    viewA.unmount();

    // Case 1B: in-flight 0 -> 190, non-durable wheel impulse, strip reaches 190, then widens 320 -> 520 during confirmation.
    const viewB = renderWithSections();
    await user.click(link('Signatures'));
    const listB = screen.getByRole('list');
    const smoothB = installSmoothScrollStub(listB, 0);
    setLayout(listB, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());

    fireEvent.wheel(listB, { deltaX: 40, deltaY: 0 });
    smoothB.step(190);
    frames.flush(1);
    setLayout(listB, { clientWidth: 520, scrollWidth: 700 });
    smoothB.step(180);
    act(() => ResizeObserverMock.latest().trigger());
    frames.flush(4);

    // Must recenter to 90.
    expect(smoothB.targets).toEqual([190, 90]);
    viewB.unmount();

    // Case 1D: backward animation 350 -> 190 passes 240 with ignored wheel, then widens 320 -> 520 clamping 240 -> 180.
    renderWithSections();
    const listD = screen.getByRole('list');
    const smoothD = installSmoothScrollStub(listD, 350);
    setLayout(listD, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    await user.click(link('Signatures'));
    expect(smoothD.targets).toEqual([190]);

    fireEvent.wheel(listD, { deltaX: 40, deltaY: 0 });
    smoothD.step(240);
    frames.flush(1);
    setLayout(listD, { clientWidth: 520, scrollWidth: 700 });
    smoothD.step(180);
    act(() => ResizeObserverMock.latest().trigger());
    frames.flush(4);

    // 240 stayed within [190, 350] so widening must still recenter to 90.
    expect(smoothD.targets).toEqual([190, 90]);
  });

  it('documents the 1 px bound tolerance on in-flight overshoot (510 px recenters, 512 px locks)', async () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    const user = userEvent.setup();

    // At 510 px (maxScroll = 190 === target), end < target - 1 is false -> prioritizes recentering to 95.
    const view510 = renderWithSections();
    await user.click(link('Signatures'));
    const list510 = screen.getByRole('list');
    const smooth510 = installSmoothScrollStub(list510, 0);
    setLayout(list510, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    fireEvent.wheel(list510, { deltaX: 120, deltaY: 0 });
    smooth510.step(240);
    frames.flush(1);
    setLayout(list510, { clientWidth: 510, scrollWidth: 700 });
    smooth510.step(190);
    act(() => ResizeObserverMock.latest().trigger());
    frames.flush(4);
    expect(smooth510.targets).toEqual([190, 95]);
    view510.unmount();

    // At 512 px (maxScroll = 188 < 189), end < target - 1 is true -> locks clamped overshoot at 188.
    renderWithSections();
    await user.click(link('Signatures'));
    const list512 = screen.getByRole('list');
    const smooth512 = installSmoothScrollStub(list512, 0);
    setLayout(list512, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    fireEvent.wheel(list512, { deltaX: 120, deltaY: 0 });
    smooth512.step(240);
    frames.flush(1);
    setLayout(list512, { clientWidth: 512, scrollWidth: 700 });
    smooth512.step(188);
    act(() => ResizeObserverMock.latest().trigger());
    frames.flush(4);
    expect(smooth512.targets).toEqual([190]);
    expect(smooth512.current).toBe(188);
    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();
  });

  it('does not let progressive ResizeObserver notifications reset confirmation of a stable manual stop at 180, while still recentering a non-durable impulse', async () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    const user = userEvent.setup();

    // Case A: manual wheel stops at 180 (target 190), then width grows by +10 px per frame from 320 to 520.
    const viewA = renderWithSections();
    await user.click(link('Signatures'));
    const listA = screen.getByRole('list');
    const smoothA = installSmoothScrollStub(listA, 0);
    setLayout(listA, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smoothA.targets).toEqual([190]);

    fireEvent.wheel(listA, { deltaX: 40, deltaY: 0 });
    smoothA.step(180);

    // Grow clientWidth progressively 330..520 (20 resize notifications, 1 rAF per step, scrollLeft immobile at 180).
    for (let width = 330; width <= 520; width += 10) {
      setLayout(listA, { clientWidth: width, scrollWidth: 700 });
      act(() => ResizeObserverMock.latest().trigger());
      frames.flush(1);
    }
    frames.flush(4);

    // Must lock at 180 with zero extra writes, NOT overwrite to 90.
    expect(smoothA.targets).toEqual([190]);
    expect(smoothA.current).toBe(180);
    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();

    // Switching to another active section unlocks centering.
    setLayout(link('Mocktails'), { offsetLeft: 560, offsetWidth: 100 });
    await user.click(link('Mocktails'));
    expect(smoothA.targets).toEqual([190, 180]);
    viewA.unmount();

    // Case B (control): non-durable impulse while animation keeps moving toward target during progressive widening -> must reach final center 90.
    const viewB = renderWithSections();
    await user.click(link('Signatures'));
    const listB = screen.getByRole('list');
    const smoothB = installSmoothScrollStub(listB, 0);
    setLayout(listB, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());

    fireEvent.wheel(listB, { deltaX: 40, deltaY: 0 });
    const steps = [60, 100, 130, 155, 170, 180];
    steps.forEach((pos, idx) => {
      smoothB.step(pos);
      setLayout(listB, { clientWidth: 340 + idx * 36, scrollWidth: 700 });
      act(() => ResizeObserverMock.latest().trigger());
      frames.flush(1);
    });
    setLayout(listB, { clientWidth: 520, scrollWidth: 700 });
    act(() => ResizeObserverMock.latest().trigger());
    frames.flush(4);

    expect(smoothB.targets).toEqual([190, 90]);
    viewB.unmount();

    // Case C: when a slow start has already stopped its rAF loop (frameId === 0, inFlight still true),
    // a subsequent manual wheel + ResizeObserver must re-arm watchSettle and lock once stable.
    const viewC = renderWithSections();
    await user.click(link('Signatures'));
    const listC = screen.getByRole('list');
    const smoothC = installSmoothScrollStub(listC, 0);
    setLayout(listC, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    // Let the initial rAF loop terminate off-target without any manual gesture (frameId becomes 0).
    frames.flush(4);
    expect(frames.pendingCount).toBe(0);
    fireEvent.wheel(listC, { deltaX: 40, deltaY: 0 });
    setLayout(listC, { clientWidth: 340, scrollWidth: 700 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(frames.pendingCount).toBe(1);
    frames.flush(4);
    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();
    expect(smoothC.targets).toEqual([190]);
    viewC.unmount();
  });

  it('preserves an in-flight manual overshoot when filtering clamps scrollLeft before refresh, while recentering normal arrival and cleaning up on section change or unmount', async () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    const user = userEvent.setup();

    // Case A: active section is #2 (Signatures, offsetLeft 300, width 100, scrollWidth 700, clientWidth 320, target 190).
    // Manual overshoot to 240, then search removes preceding Classics (-284 px -> scrollWidth 416, maxScroll 96, clamped 240 -> 96)
    // before the observer refresh reads the DOM.
    const viewA = renderWithSections();
    await user.click(link('Signatures'));
    const listA = screen.getByRole('list');
    const smoothA = installSmoothScrollStub(listA, 0);
    setLayout(listA, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smoothA.targets).toEqual([190]);

    fireEvent.wheel(listA, { deltaX: 120, deltaY: 0 });
    smoothA.step(240);
    frames.flush(1);

    // Apply the clamped geometry before rerender so the refresh sees 96 === clamp(190).
    setLayout(listA, { clientWidth: 320, scrollWidth: 416 });
    setLayout(link('Signatures'), { offsetLeft: 16, offsetWidth: 100 });
    smoothA.step(96);
    viewA.rerender(<SectionNav items={items.slice(1)} />);
    frames.flush(4);

    // Must preserve 96 (zero overwrite to 0) and lock.
    expect(smoothA.targets).toEqual([190]);
    expect(smoothA.current).toBe(96);
    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();

    // Switching section unlocks cleanly.
    setLayout(link('Mocktails'), { offsetLeft: 260, offsetWidth: 100 });
    await user.click(link('Mocktails'));
    expect(smoothA.targets).toEqual([190, 96]);
    viewA.unmount();

    // Case B (control): impulse without overshoot, predecessor removed clamping 190 -> 96 before refresh -> must recenter to 0.
    const viewB = renderWithSections();
    await user.click(link('Signatures'));
    const listB = screen.getByRole('list');
    const smoothB = installSmoothScrollStub(listB, 0);
    setLayout(listB, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());

    fireEvent.wheel(listB, { deltaX: 40, deltaY: 0 });
    smoothB.step(190);
    frames.flush(1);
    setLayout(listB, { clientWidth: 320, scrollWidth: 416 });
    setLayout(link('Signatures'), { offsetLeft: 16, offsetWidth: 100 });
    smoothB.step(96);
    viewB.rerender(<SectionNav items={items.slice(1)} />);
    frames.flush(4);
    expect(smoothB.targets).toEqual([190, 0]);
    viewB.unmount();

    // Case C: activeId changes during settling -> new section centers immediately without stale lock.
    const viewC = renderWithSections();
    await user.click(link('Signatures'));
    const listC = screen.getByRole('list');
    const smoothC = installSmoothScrollStub(listC, 0);
    setLayout(listC, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    setLayout(link('Mocktails'), { offsetLeft: 420, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    fireEvent.wheel(listC, { deltaX: 120, deltaY: 0 });
    smoothC.step(240);
    await user.click(link('Mocktails'));
    expect(smoothC.targets).toEqual([190, 310]);
    viewC.unmount();

    // Case D: unmount during settling leaves zero pending rAF callbacks.
    const viewD = renderWithSections();
    await user.click(link('Signatures'));
    const listD = screen.getByRole('list');
    const smoothD = installSmoothScrollStub(listD, 0);
    setLayout(listD, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Signatures'), { offsetLeft: 300, offsetWidth: 100 });
    act(() => ResizeObserverMock.latest().trigger());
    fireEvent.wheel(listD, { deltaX: 120, deltaY: 0 });
    smoothD.step(240);
    viewD.rerender(<SectionNav items={items.slice(1)} />);
    viewD.unmount();
    expect(frames.pendingCount).toBe(0);
  });

  it('defers lock across filtering during an in-flight impulse: recenters if it reaches target, locks if durable', () => {
    installResizeObserverMock();
    const frames = installFrameStub();

    // Case 2A: non-durable wheel impulse at 202 during 0 -> 296, search removes another section (same activeId),
    // strip finishes at 296, then late Inter widens the active link -> must recenter to 322.
    const viewA = renderWithSections();
    const listA = screen.getByRole('list');
    const smoothA = installSmoothScrollStub(listA, 0);
    setLayout(listA, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 903 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smoothA.targets).toEqual([296]);

    smoothA.step(202);
    fireEvent.wheel(listA, { deltaX: 450, deltaY: 0 });
    viewA.rerender(<SectionNav items={[items[0]!, items[2]!]} />);
    expect(smoothA.targets).toEqual([296]);

    // Animation completes at 296, then Inter arrives.
    smoothA.step(296);
    frames.flush(4);
    setLayout(listA, { clientWidth: 375, scrollWidth: 1213 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 955 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smoothA.targets).toEqual([296, 322]);
    viewA.unmount();

    // Case 2B: durable manual move to 190 during 0 -> 296, search removes another section (same activeId),
    // strip stays at 190 -> must lock with zero extra writes even after Inter arrives.
    const viewB = renderWithSections();
    const listB = screen.getByRole('list');
    const smoothB = installSmoothScrollStub(listB, 0);
    setLayout(listB, { clientWidth: 375, scrollWidth: 1600 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 903 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smoothB.targets).toEqual([296]);

    fireEvent.wheel(listB, { deltaX: -120, deltaY: 0 });
    smoothB.step(190);
    viewB.rerender(<SectionNav items={[items[0]!, items[2]!]} />);
    frames.flush(4);

    expect(ResizeObserverMock.latest().disconnect).toHaveBeenCalled();
    setLayout(listB, { clientWidth: 375, scrollWidth: 1213 });
    setLayout(link('Classics'), { offsetLeft: 32, offsetWidth: 955 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(smoothB.targets).toEqual([296]);
    expect(smoothB.current).toBe(190);
  });

  it('does not schedule animation frames when scrollLeft jumps synchronously (reduced motion)', () => {
    installResizeObserverMock();
    const frames = installFrameStub();
    renderWithSections();
    const list = screen.getByRole('list');
    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(link('Classics'), { offsetLeft: 16, offsetWidth: 472 });

    act(() => ResizeObserverMock.latest().trigger());

    expect(list.scrollLeft).toBe(92);
    expect(frames.request).not.toHaveBeenCalled();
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

    // Guest scrolls horizontally while on Classics without emitting scroll before resize triggers the lock.
    list.scrollLeft = 240;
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

  it('recomputes the active center on filtering without ResizeObserver and ignores identical items', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const user = userEvent.setup();
    const { rerender } = renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Signatures');
    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 260, offsetWidth: 100 });
    await user.click(active);
    expect(list.scrollLeft).toBe(150);

    setLayout(list, { scrollWidth: 540 });
    setLayout(active, { offsetLeft: 100 });
    rerender(<SectionNav items={items.slice(1)} />);
    expect(active).toHaveAttribute('aria-current', 'true');
    expect(list.scrollLeft).toBe(0);

    setLayout(list, { scrollWidth: 700 });
    setLayout(active, { offsetLeft: 260 });
    rerender(<SectionNav items={items} />);
    expect(active).toHaveAttribute('aria-current', 'true');
    expect(list.scrollLeft).toBe(150);

    list.scrollLeft = 80;
    fireEvent.scroll(list);
    rerender(<SectionNav items={[...items]} />);
    expect(list.scrollLeft).toBe(80);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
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

  describe('with a section behind the sticky bars', () => {
    const BARS = 368;

    /** Lays the sections out one below the other, 96 px apart, the first one from `top`. */
    function layOutFrom(top: number, height = 1000) {
      items.forEach(({ anchorId }, index) => {
        const start = top + index * (height + 96);
        section(anchorId).style.scrollMarginTop = `${BARS}px`;
        section(anchorId).getBoundingClientRect = () =>
          ({ top: start, bottom: start + height }) as DOMRect;
      });
    }

    function scrollPage(top: number, height?: number) {
      layOutFrom(top, height);
      fireEvent.scroll(window);
    }

    /** What the observer reports when the band is still behind the bars after a jump. */
    function reportFirstSection() {
      act(() =>
        IntersectionObserverMock.latest().trigger([
          { target: section('section-1'), isIntersecting: true },
        ]),
      );
    }

    it('marks the section reached with Enter, not the hidden one before it, and keeps the focus', async () => {
      const user = userEvent.setup();
      renderWithSections();
      layOutFrom(600);
      await user.tab();
      await user.tab();
      await user.keyboard('{Enter}');

      scrollPage(BARS - 96 - 1000);
      reportFirstSection();

      expect(screen.getAllByRole('button', { current: true })).toEqual([link('Signatures')]);
      expect(link('Signatures')).toHaveFocus();
    });

    it('follows a manual scroll out of the first section and back', () => {
      renderWithSections();
      layOutFrom(0);
      reportFirstSection();
      expect(link('Classics')).toHaveAttribute('aria-current', 'true');

      scrollPage(BARS - 1000);
      expect(screen.getAllByRole('button', { current: true })).toEqual([link('Signatures')]);

      // One pixel of the first section is enough to give it back its priority
      scrollPage(BARS - 1000 + 1);
      expect(screen.getAllByRole('button', { current: true })).toEqual([link('Classics')]);
    });

    it('marks a section further up as soon as its link is used, and until the scroll gets there', async () => {
      const user = userEvent.setup();
      renderWithSections();
      scrollPage(BARS - 2 * 1096);
      expect(link('Mocktails')).toHaveAttribute('aria-current', 'true');

      await user.click(link('Classics'));
      expect(screen.getAllByRole('button', { current: true })).toEqual([link('Classics')]);

      // The first frames: the target is still behind the bars
      scrollPage(BARS - 2 * 1096 + 10);
      expect(screen.getAllByRole('button', { current: true })).toEqual([link('Classics')]);

      scrollPage(BARS);
      expect(screen.getAllByRole('button', { current: true })).toEqual([link('Classics')]);

      // Once there, the mark follows the page again
      scrollPage(BARS - 1096);
      expect(screen.getAllByRole('button', { current: true })).toEqual([link('Signatures')]);
    });

    it.each(['scrollend', 'touchmove'])(
      'marks the readable section when %s cuts the way up short',
      async (type) => {
        const user = userEvent.setup();
        renderWithSections();
        scrollPage(BARS - 2 * 1096);
        await user.click(link('Classics'));
        scrollPage(BARS - 2 * 1096 + 10);

        fireEvent(window, new Event(type));

        expect(screen.getAllByRole('button', { current: true })).toEqual([link('Mocktails')]);
      },
    );

    it('leaves the choice between several readable sections to the band', async () => {
      const user = userEvent.setup();
      renderWithSections();
      await user.click(link('Signatures'));

      // The end of the page: the jump stops short, with the first two sections in view
      scrollPage(BARS + 20, 100);
      expect(link('Signatures')).toHaveAttribute('aria-current', 'true');

      reportFirstSection();
      expect(link('Classics')).toHaveAttribute('aria-current', 'true');
    });

    it('checks again when the screen is resized or a search changes the sections', () => {
      const { rerender } = renderWithSections();
      layOutFrom(BARS - 1000);
      fireEvent(window, new Event('resize'));
      expect(link('Signatures')).toHaveAttribute('aria-current', 'true');

      rerender(
        <>
          <SectionNav items={[items[0]!, items[2]!]} />
          {items.map((item) => (
            <section key={item.anchorId} id={item.anchorId} />
          ))}
        </>,
      );
      reportFirstSection();
      expect(link('Mocktails')).toHaveAttribute('aria-current', 'true');
    });

    it('stops listening to the page once unmounted', () => {
      const removeListener = vi.spyOn(window, 'removeEventListener');
      const { unmount } = renderWithSections();

      unmount();

      const removed = removeListener.mock.calls.map(([type]) => type);
      expect(removed).toEqual(
        expect.arrayContaining(['scroll', 'resize', 'scrollend', 'touchmove']),
      );
    });
  });
});

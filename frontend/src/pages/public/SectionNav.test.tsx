import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  IntersectionObserverMock,
  installIntersectionObserverMock,
} from '../../test/intersectionObserverMock';
import SectionNav from './SectionNav';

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

    expect(screen.getByRole('navigation', { name: 'Menu sections' })).toBeInTheDocument();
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

    const list = screen.getByRole('list');
    expect(list.className).toContain('max-sm:[mask-image:linear-gradient(to_right,transparent');
    expect(list).toHaveClass('overflow-x-auto', 'max-sm:-mx-4', 'max-sm:px-4');
  });

  it('underlines the active section in brass, the others in the muted text color', () => {
    renderWithSections();

    expect(link('Classics')).toHaveClass('border-accent', 'text-fg', 'font-semibold');
    expect(link('Classics')).not.toHaveClass('bg-accent');
    // Inside the link: the scrolling list would clip an outer ring to a vertical line
    expect(link('Classics')).toHaveClass('focus-visible:outline-offset-[-2px]');
    expect(link('Classics')).not.toHaveClass('focus-visible:outline-offset-2');
    expect(link('Signatures')).toHaveClass('border-transparent', 'text-fg-muted');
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

  it('stops observing sections, resize and scroll when unmounted', () => {
    installResizeObserverMock();
    const { unmount } = renderWithSections();
    const intersectionObserver = IntersectionObserverMock.latest();
    const resizeObserver = ResizeObserverMock.latest();
    const list = screen.getByRole('list');
    const removeListener = vi.spyOn(list, 'removeEventListener');

    unmount();

    expect(intersectionObserver.disconnect).toHaveBeenCalled();
    expect(resizeObserver.disconnect).toHaveBeenCalled();
    expect(removeListener).toHaveBeenCalledWith('scroll', expect.any(Function));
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

    // No overflow: scrollWidth === clientWidth clamps to 0.
    setLayout(list, { clientWidth: 500, scrollWidth: 500 });
    act(() => ResizeObserverMock.latest().trigger());
    expect(list.scrollLeft).toBe(0);
  });

  it('preserves manual horizontal scroll right or left even after later link or strip resizes', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 472 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(92);

    // Guest scrolls right manually.
    list.scrollLeft = 210;
    fireEvent.scroll(list);
    expect(resizeObserver.disconnect).toHaveBeenCalled();

    // Subsequent font load and viewport resize must leave the guest position intact.
    setLayout(list, { clientWidth: 375, scrollWidth: 704 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(210);
  });

  it('preserves manual horizontal scroll to the left after mount centering', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 472 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(92);

    // Guest scrolls left manually.
    list.scrollLeft = 20;
    fireEvent.scroll(list);
    expect(resizeObserver.disconnect).toHaveBeenCalled();

    setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
    act(() => resizeObserver.trigger());
    expect(list.scrollLeft).toBe(20);
  });

  it('ignores programmatic smooth-scroll frames (including 1 px rounding) and still recenters on resize', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();

    // Simulate CSS scroll-behavior: smooth, where assigning scrollLeft does not jump synchronously.
    let currentScroll = 0;
    const assignedTargets: number[] = [];
    Object.defineProperty(list, 'scrollLeft', {
      configurable: true,
      get: () => currentScroll,
      set: (value: number) => {
        assignedTargets.push(value);
      },
    });

    setLayout(list, { clientWidth: 320, scrollWidth: 700 });
    setLayout(active, { offsetLeft: 16, offsetWidth: 472 });
    act(() => resizeObserver.trigger());
    expect(assignedTargets.at(-1)).toBe(92);

    // Intermediate smooth-scroll frames, ending with 1 px browser rounding overshoot (93 vs 92).
    for (const step of [25, 60, 93]) {
      currentScroll = step;
      fireEvent.scroll(list);
    }
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();

    // Late font arrival still recenters to 94.
    setLayout(active, { offsetLeft: 16, offsetWidth: 476 });
    act(() => resizeObserver.trigger());
    expect(assignedTargets.at(-1)).toBe(94);
  });

  it('ignores smooth-scroll reversal momentum before settling, then locks on manual scroll', () => {
    installResizeObserverMock();
    renderWithSections();
    const list = screen.getByRole('list');
    const active = link('Classics');
    const resizeObserver = ResizeObserverMock.latest();

    let currentScroll = 96;
    const assignedTargets: number[] = [];
    Object.defineProperty(list, 'scrollLeft', {
      configurable: true,
      get: () => currentScroll,
      set: (value: number) => {
        assignedTargets.push(value);
      },
    });

    setLayout(list, { clientWidth: 320, scrollWidth: 900 });
    setLayout(active, { offsetLeft: 327, offsetWidth: 138 });
    act(() => resizeObserver.trigger());
    expect(assignedTargets.at(-1)).toBe(236);

    // Smooth-scroll reversal coasts briefly backward (96 -> 94.8) before moving to 236.
    for (const step of [94.8, 120, 236]) {
      currentScroll = step;
      fireEvent.scroll(list);
    }
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();

    // Once settled at 236, late font arrival still recenters to 240.5.
    setLayout(active, { offsetLeft: 331, offsetWidth: 139 });
    act(() => resizeObserver.trigger());
    expect(assignedTargets.at(-1)).toBe(240.5);

    // After arriving at 241 (within 1 px rounding), a manual scroll disconnects.
    currentScroll = 241;
    fireEvent.scroll(list);
    expect(resizeObserver.disconnect).not.toHaveBeenCalled();

    currentScroll = 180;
    fireEvent.scroll(list);
    expect(resizeObserver.disconnect).toHaveBeenCalled();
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

    // Guest scrolls horizontally while on Classics.
    list.scrollLeft = 240;
    fireEvent.scroll(list);
    expect(firstObserver.disconnect).toHaveBeenCalled();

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

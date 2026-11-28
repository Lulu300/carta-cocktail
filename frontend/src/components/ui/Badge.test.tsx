import { describe, it, expect } from 'vitest';
import { render, screen } from '../../test/test-utils';
import Badge from './Badge';

/** Opacity of each background utility that has one (`bg-canvas/90` gives 90). */
function backgroundOpacities(element: HTMLElement): number[] {
  return [...element.classList]
    .map((name) => /^bg-[\w-]+\/(\d+)$/.exec(name)?.[1])
    .filter((opacity) => opacity !== undefined)
    .map(Number);
}

describe('Badge', () => {
  it('uses the neutral tone by default', () => {
    render(<Badge>Draft</Badge>);
    expect(screen.getByText('Draft')).toHaveClass('bg-surface-2', 'text-fg-muted', 'rounded-full');
  });

  it('applies the requested tone', () => {
    render(<Badge tone="danger">Empty</Badge>);
    expect(screen.getByText('Empty')).toHaveClass('bg-danger/10', 'text-danger');
  });

  describe('on a photo', () => {
    it('has an opaque background instead of a translucent tint', () => {
      render(
        <Badge tone="success" onMedia>
          12 servings
        </Badge>,
      );
      const badge = screen.getByText('12 servings');

      expect(badge).toHaveClass('bg-canvas/90', 'text-fg', 'ring-1');
      // Keeps the dark colors of the pill in the light theme (index.css)
      expect(badge).toHaveClass('on-media');
      expect(badge).not.toHaveClass('bg-success/10');
      expect(badge).not.toHaveClass('text-success');
      expect(backgroundOpacities(badge)).toEqual([90]);
    });

    it('shows the tone as a decorative dot', () => {
      render(
        <Badge tone="warning" onMedia>
          2 servings
        </Badge>,
      );
      const dot = screen.getByText('2 servings').querySelector('[aria-hidden="true"]');

      expect(dot).toHaveClass('bg-warning', 'rounded-full');
    });

    it('draws no dot off a photo', () => {
      render(<Badge tone="warning">2 servings</Badge>);
      expect(screen.getByText('2 servings').querySelector('[aria-hidden="true"]')).toBeNull();
    });
  });

  describe('bare', () => {
    it('shows the tone as a dot next to the text, without a pill', () => {
      render(
        <Badge tone="warning" bare>
          2 servings
        </Badge>,
      );
      const badge = screen.getByText('2 servings');

      expect(badge).toHaveClass('text-fg-soft', 'tabular-nums');
      expect(backgroundOpacities(badge)).toEqual([]);
      expect(badge.className).not.toMatch(/\bbg-/);
      expect(badge.querySelector('[aria-hidden="true"]')).toHaveClass('bg-warning');
    });
  });
});

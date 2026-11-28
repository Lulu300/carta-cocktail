import type { ComponentPropsWithRef } from 'react';
import { cx } from './classNames';

type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

interface BadgeProps extends ComponentPropsWithRef<'span'> {
  tone?: BadgeTone;
  /** Laid over a photo: an opaque pill whose tone is a dot, readable on any picture. */
  onMedia?: boolean;
  /** A dot and the text, without a pill: for a compact row, where a pill would be too loud. */
  bare?: boolean;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-fg-muted',
  accent: 'bg-accent/12 text-accent',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
  info: 'bg-info/10 text-info',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-fg-muted',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

// The tinted tones let the photo show through: their colored text fell to 1.3:1 on a
// light or saturated picture. Over a photo the background is opaque and the text neutral;
// the ring keeps the pill apart from a picture of the same shade. `on-media` (index.css)
// keeps the dark colors in the light theme: the pill sits on the picture, not on the page.
const ON_MEDIA_CLASSES =
  'on-media gap-1.5 px-2.5 py-1 bg-canvas/90 backdrop-blur-sm text-fg font-semibold tabular-nums ring-1 ring-black/30 shadow-sm';

const BARE_CLASSES = 'gap-1.5 text-fg-soft font-semibold tabular-nums';

function lookClasses(tone: BadgeTone, onMedia: boolean, bare: boolean): string {
  if (onMedia) return ON_MEDIA_CLASSES;
  if (bare) return BARE_CLASSES;
  return cx('px-2 py-0.5 font-medium', TONE_CLASSES[tone]);
}

export default function Badge({
  tone = 'neutral',
  onMedia = false,
  bare = false,
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full text-xs',
        lookClasses(tone, onMedia, bare),
        className,
      )}
      {...rest}
    >
      {(onMedia || bare) && (
        <span
          aria-hidden="true"
          className={cx('size-1.5 shrink-0 rounded-full', DOT_CLASSES[tone])}
        />
      )}
      {children}
    </span>
  );
}

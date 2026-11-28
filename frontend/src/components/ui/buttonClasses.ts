import { cx, focusRingClasses } from './classNames';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

// The brass is for the primary action alone: the other variants stay in the text colors.
const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-accent hover:bg-accent-hover text-on-accent font-semibold',
  secondary: 'border border-line-strong text-fg hover:bg-surface-2 font-medium',
  ghost: 'text-fg-muted hover:text-fg font-medium',
  danger: 'border border-danger/40 text-danger hover:bg-danger/10 font-medium',
};

// 44 px high on a phone, for a finger; 40 px from sm.
const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3 text-sm',
  md: 'min-h-11 sm:min-h-10 px-4 text-sm',
};

export interface ButtonLook {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

/** The classes of a button, for a link that looks like one. */
export function buttonClasses({ variant = 'primary', size = 'md', className }: ButtonLook) {
  return cx(
    'inline-flex items-center justify-center gap-2 rounded-control transition-colors',
    'disabled:opacity-50 disabled:cursor-not-allowed',
    focusRingClasses,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className,
  );
}

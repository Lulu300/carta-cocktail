import type { ComponentPropsWithRef } from 'react';
import { buttonClasses, type ButtonLook } from './buttonClasses';
import Spinner from './Spinner';

interface ButtonProps extends ComponentPropsWithRef<'button'>, Omit<ButtonLook, 'className'> {
  /** Disables the button and shows a spinner while an action is pending. */
  loading?: boolean;
}

export default function Button({
  variant,
  size,
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, className })}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

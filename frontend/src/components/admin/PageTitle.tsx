import type { ReactNode } from 'react';
import { cx } from '../ui/classNames';

interface PageTitleProps {
  children: ReactNode;
  /** Margins, set by the page: some titles share a row with the page actions. */
  className?: string;
}

/** The title of an admin page, in the title font and the text color: the brass is for actions. */
export default function PageTitle({ children, className }: PageTitleProps) {
  return (
    <h1 className={cx('font-serif text-title font-semibold text-fg', className)}>{children}</h1>
  );
}

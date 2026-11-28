import type { ReactNode } from 'react';

type PageWidth = 'form' | 'list';

// A form reads best in a 48rem column; a list or a table uses the whole width.
const WIDTH_CLASSES: Record<PageWidth, string> = {
  form: 'max-w-3xl',
  list: 'w-full',
};

interface PageContainerProps {
  width: PageWidth;
  children: ReactNode;
}

/**
 * Column of an admin page. Every width starts at the left edge of the content, so the
 * page title stays in the same place from one page to the next.
 */
export default function PageContainer({ width, children }: PageContainerProps) {
  return <div className={WIDTH_CLASSES[width]}>{children}</div>;
}

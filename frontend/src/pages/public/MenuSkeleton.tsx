import Skeleton from '../../components/ui/Skeleton';
import { cx } from '../../components/ui/classNames';
import PublicLoading from './PublicLoading';
import { CARD_GRID, PAGE_CONTAINER } from './publicLayout';

const PLACEHOLDER_CARDS = [1, 2, 3, 4];

/** Shape of a cocktail menu while it loads: title, search bar and four cards. */
export default function MenuSkeleton() {
  return (
    <PublicLoading className={cx(PAGE_CONTAINER, 'py-8')}>
      <Skeleton className="h-10 w-2/3 sm:w-1/2 mx-auto mb-8" />
      <Skeleton className="h-12 w-full mb-12" />
      <div className={CARD_GRID}>
        {PLACEHOLDER_CARDS.map((card) => (
          <div
            key={card}
            className="bg-surface border border-line rounded-card shadow-card overflow-hidden"
          >
            <Skeleton className="aspect-[4/3] rounded-none" />
            <div className="p-5 space-y-3">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          </div>
        ))}
      </div>
    </PublicLoading>
  );
}

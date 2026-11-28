import Skeleton from '../../components/ui/Skeleton';
import { cx } from '../../components/ui/classNames';
import PublicLoading from './PublicLoading';
import { RECIPE_CONTAINER } from './publicLayout';

const PLACEHOLDER_LINES = [1, 2, 3];

/** Shape of a recipe card while it loads: image, title, ingredients and steps, side by side from lg. */
export default function CocktailSkeleton() {
  return (
    <PublicLoading className={cx(RECIPE_CONTAINER, 'py-8')}>
      <Skeleton className="h-5 w-32 mb-6" />
      <div className="bg-surface border border-line rounded-xl overflow-hidden lg:grid lg:grid-cols-[5fr_7fr]">
        <div className="lg:p-6 lg:pr-0">
          <Skeleton className="aspect-video lg:aspect-[4/5] rounded-none lg:rounded-lg" />
        </div>
        <div className="p-5 sm:p-8 space-y-4">
          <Skeleton className="h-9 w-1/2" />
          <Skeleton className="h-5 w-3/4" />
          {PLACEHOLDER_LINES.map((line) => (
            <Skeleton key={line} className="h-4 w-2/3" />
          ))}
        </div>
      </div>
    </PublicLoading>
  );
}

import Skeleton from '../../components/ui/Skeleton';
import { cx } from '../../components/ui/classNames';
import PublicLoading from './PublicLoading';
import { RECIPE_CONTAINER } from './publicLayout';

const PLACEHOLDER_LINES = [1, 2, 3];

/** Shape of a recipe while it loads: image, title, ingredients and steps, side by side from lg. */
export default function CocktailSkeleton() {
  return (
    <PublicLoading className={cx(RECIPE_CONTAINER, 'py-8')}>
      <Skeleton className="h-5 w-32 my-3 mb-7" />
      <div className="lg:grid lg:grid-cols-[5fr_7fr] lg:gap-14">
        <Skeleton className="aspect-[4/3] lg:aspect-[4/5] rounded-card" />
        <div className="pt-6 lg:pt-2 space-y-4">
          <Skeleton className="h-14 w-1/2" />
          <Skeleton className="h-5 w-3/4" />
          {PLACEHOLDER_LINES.map((line) => (
            <Skeleton key={line} className="h-4 w-2/3" />
          ))}
        </div>
      </div>
    </PublicLoading>
  );
}

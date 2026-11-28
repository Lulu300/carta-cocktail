import { cx } from '../../ui/classNames';
import { parseTags } from '../../../utils/parseTags';

interface TagListProps {
  /** Comma-separated, as stored or as typed in the form. */
  tags: string | null | undefined;
  className?: string;
}

/** The tags as a line of muted text, "sour · citrus": the brass stays for the actions. */
export default function TagList({ tags, className }: TagListProps) {
  const tagList = parseTags(tags);
  if (tagList.length === 0) return null;

  return (
    <p className={cx('text-[0.8125rem] text-fg-muted', className)}>
      {tagList.map((tag, index) => (
        // The same tag may be typed twice: the index keeps the keys unique.
        <span key={`${index}-${tag}`}>
          {index > 0 && <span aria-hidden="true">{' · '}</span>}
          <span>{tag}</span>
        </span>
      ))}
    </p>
  );
}

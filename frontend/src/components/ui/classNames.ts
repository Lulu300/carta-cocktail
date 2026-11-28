type ClassValue = string | false | null | undefined;

/** Joins the truthy class names, so conditional classes stay readable. */
export function cx(...classes: ClassValue[]): string {
  return classes.filter(Boolean).join(' ');
}

/** Keyboard focus ring shared by every interactive primitive. */
export const focusRingClasses =
  'focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2';

/** Focus of a text field: a brass border and a 3 px halo against it. */
export const fieldFocusClasses =
  'focus-visible:border-accent focus-visible:outline-3 focus-visible:outline-accent/25 focus-visible:outline-offset-0';

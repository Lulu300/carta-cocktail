import type { KeyboardEvent } from 'react';

/**
 * For a button that hands the focus over: Enter acts as the key goes down, then the focus moves
 * to a field or to Save. Held down, the key would submit the form from there: one gesture must
 * not do both (E-153, C-102). Only the repeats of that press are stopped, wherever the focus went.
 * The next press is free.
 */
export function stopHeldEnter(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key !== 'Enter') return;
  // Held down since another control: that press was not meant for this button.
  if (event.repeat) {
    event.preventDefault();
    return;
  }
  const page = event.currentTarget.ownerDocument;
  const release = () => {
    page.removeEventListener('keydown', onKeyDown, true);
    page.removeEventListener('keyup', onKeyUp, true);
  };
  const onKeyDown = (next: globalThis.KeyboardEvent) => {
    if (next.key !== 'Enter') return;
    if (next.repeat) next.preventDefault();
    // The release went to another window: this is already a new press.
    else release();
  };
  const onKeyUp = (next: globalThis.KeyboardEvent) => {
    if (next.key === 'Enter') release();
  };
  page.addEventListener('keydown', onKeyDown, true);
  page.addEventListener('keyup', onKeyUp, true);
}

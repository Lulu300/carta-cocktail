import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import IconButton from '../ui/IconButton';
import { errorMessage } from '../ui/ToastStore';

interface Refusal {
  error: Error | null;
  isError: boolean;
  reset: () => void;
}

export interface FormMutation extends Refusal {
  /** Only this draft's request, unlike isSubmitting which includes other drafts on this row. */
  isPending?: boolean;
  isSubmitting: boolean;
}

/** Keep the live region separate from its button so focus never repeats the message. */
export default function FormError({
  mutation,
  detach = mutation.reset,
  fallbackFocus,
  focusErrorFrom,
}: {
  mutation: Refusal;
  detach?: () => void;
  fallbackFocus?: RefObject<HTMLButtonElement | null>;
  /** For a submit button that stays focused while waiting, respect any move since submission. */
  focusErrorFrom?: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  const { error, isError, reset } = mutation;
  const dismiss = useRef<HTMLButtonElement>(null);

  // The dialog unmounts its content on close. Detach even if the request
  // has yet to answer, so it cannot close or report in the next draft.
  useLayoutEffect(() => detach, [detach]);
  useLayoutEffect(() => {
    if (!isError) return;
    // The disabled submit button may have lost focus. Reveal the entire
    // message, including lines below the dismiss button on a narrow phone.
    const reveal = () => {
      if (focusErrorFrom && document.activeElement !== focusErrorFrom.current) return;
      dismiss.current?.focus({ preventScroll: true });
      dismiss.current?.scrollIntoView?.({ block: 'center' });
    };
    // A refusal can arrive underneath the discard question. Its parent
    // is inert until the native dialog closes. Unmounting cancels the retry.
    const question = document.querySelector('dialog[open][role="alertdialog"]');
    if (!question) return reveal();
    question.addEventListener('close', reveal, { once: true });
    return () => question.removeEventListener('close', reveal);
  }, [isError, error, focusErrorFrom]);

  const acknowledge = () => {
    const submit = dismiss.current?.form?.querySelector<HTMLButtonElement>(
      'button[type="submit"]:enabled',
    );
    (submit ?? fallbackFocus?.current)?.focus();
    reset();
  };

  return (
    <div
      className={
        isError ? 'flex items-start gap-2 rounded-control border border-danger p-2' : 'sr-only'
      }
    >
      <p
        role="alert"
        className="min-w-0 flex-1 p-2 text-small text-danger [overflow-wrap:anywhere]"
      >
        {isError && errorMessage(error)}
      </p>
      {isError && (
        <IconButton
          ref={dismiss}
          icon="close"
          label={t('common.dismissError')}
          // Firefox can omit :focus-visible after the asynchronous refusal, even on Enter.
          className="focus:outline-2 focus:outline-accent focus:outline-offset-2"
          onClick={acknowledge}
        />
      )}
    </div>
  );
}

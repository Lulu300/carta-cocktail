import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import IconButton from '../ui/IconButton';
import { errorMessage } from '../ui/ToastStore';

export interface FormMutation {
  error: Error | null;
  isError: boolean;
  isPending: boolean;
  reset: () => void;
}

/** Keep the live region separate from its button so focus never repeats the message. */
export default function FormError({ mutation }: { mutation: FormMutation }) {
  const { t } = useTranslation();
  const { error, isError, reset } = mutation;
  const dismiss = useRef<HTMLButtonElement>(null);

  // The dialog unmounts its content on close. Detach even if the request
  // has yet to answer, so it cannot close or report in the next draft.
  useLayoutEffect(() => reset, [reset]);
  useLayoutEffect(() => {
    if (!isError) return;
    // The disabled submit button may have lost focus. Reveal the entire
    // message, including lines below the dismiss button on a narrow phone.
    dismiss.current?.focus({ preventScroll: true });
    dismiss.current?.scrollIntoView?.({ block: 'center' });
  }, [isError, error]);

  const acknowledge = () => {
    dismiss.current?.form?.querySelector<HTMLElement>('button[type="submit"]')?.focus();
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

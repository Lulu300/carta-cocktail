import { useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import Modal from '../ui/Modal';
import { cx } from '../ui/classNames';

interface StepContentProps {
  /** A change of screen moves focus. A new translation of its name must not. */
  screenId: string;
  stepLabel: string;
  children: ReactNode;
}

interface WizardModalProps extends StepContentProps {
  title: string;
  /** Name of each step, shown next to its number (on a narrow screen, the current step only). */
  steps: string[];
  /** Index of the current step, or null to hide the indicator (result screens). */
  currentStep: number | null;
  onClose: () => void;
  footer?: ReactNode;
  ref?: Ref<HTMLDialogElement>;
}

// A response can replace the screen behind a discard question. Let the question
// keep focus, then take over only from the browser's fallback or the header cross.
function focusStep(node: HTMLElement, dialog: HTMLDialogElement) {
  const focus = () => node.focus({ preventScroll: true });
  const question = document.querySelector<HTMLDialogElement>('dialog[open][role="alertdialog"]');
  if (!question) return focus();
  // Native restoration runs when open is removed. Waiting for the queued close
  // event could undo a subsequent Shift+Tab back to the header.
  const observer = new MutationObserver(() => {
    if (question.open) return;
    observer.disconnect();
    const active = document.activeElement;
    if (active === document.body || active === dialog.querySelector('button')) focus();
  });
  observer.observe(question, { attributeFilter: ['open'] });
  return () => observer.disconnect();
}

// Modal mounts its body after showModal(). Keep the same dialog open and focus
// the step, never the action that replaces Next.
function StepContent({ screenId, stepLabel, children }: StepContentProps) {
  const content = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = content.current;
    const dialog = node?.closest('dialog');
    if (!node || !dialog) return;
    const cancelFocus = focusStep(node, dialog);
    dialog.scrollTop = 0;
    // Protect presses continuing a click on the previous step. A new gesture
    // must allow native word selection even if the section keeps focus.
    const keepStepFocus = (event: MouseEvent) => {
      if (event.detail <= 1) dialog.removeEventListener('mousedown', keepStepFocus);
      else if (document.activeElement === node) event.preventDefault();
    };
    dialog.addEventListener('mousedown', keepStepFocus);
    return () => {
      cancelFocus?.();
      dialog.removeEventListener('mousedown', keepStepFocus);
    };
  }, [screenId]);
  return (
    <section ref={content} aria-label={stepLabel} tabIndex={-1}>
      {children}
    </section>
  );
}

function StepIndicator({ steps, currentStep }: { steps: string[]; currentStep: number }) {
  return (
    <ol className="flex items-center justify-center gap-2 pb-2">
      {steps.map((label, index) => (
        <li
          key={label}
          className="flex items-center gap-2"
          aria-current={index === currentStep ? 'step' : undefined}
        >
          <span
            aria-hidden="true"
            className={cx(
              'w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold',
              index <= currentStep ? 'bg-accent text-on-accent' : 'bg-line text-fg-muted',
            )}
          >
            {index + 1}
          </span>
          {/* The other labels only fit on a wider screen; screen readers get every one */}
          <span
            className={cx(
              'text-xs',
              index === currentStep
                ? 'font-medium text-fg'
                : 'sr-only sm:not-sr-only text-fg-muted',
            )}
          >
            {label}
          </span>
          {index < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={cx('w-4 sm:w-8 h-0.5', index < currentStep ? 'bg-accent' : 'bg-line')}
            />
          )}
        </li>
      ))}
    </ol>
  );
}

/** Frame shared by the import wizards: modal, title and step indicator. */
export default function WizardModal({
  title,
  steps,
  currentStep,
  screenId,
  stepLabel,
  onClose,
  footer,
  children,
  ref,
}: WizardModalProps) {
  return (
    // A click outside would lose the file and every choice made so far
    <Modal
      ref={ref}
      open
      onClose={onClose}
      title={title}
      size="xl"
      footer={footer}
      closeOnBackdrop={false}
    >
      {currentStep !== null && <StepIndicator steps={steps} currentStep={currentStep} />}
      <StepContent screenId={screenId} stepLabel={stepLabel}>
        {children}
      </StepContent>
    </Modal>
  );
}

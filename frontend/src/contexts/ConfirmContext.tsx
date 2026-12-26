import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import ConfirmDialog, { type ConfirmTone } from '../components/ui/ConfirmDialog';

export interface ConfirmOptions {
  title: string;
  message?: string;
  details?: ReactNode;
  acknowledgeLabel?: string;
  confirmLabel?: string;
  tone?: ConfirmTone;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);
// Outside a dialog there is no question to cancel.
const CancelContext = createContext<() => void>(() => {});

interface Question {
  /** Changes with every question, so the dialog state (the acknowledgment box) never carries over. */
  id: number;
  /** Null once the question is answered; the id stays so the dialog closes instead of remounting. */
  options: ConfirmOptions | null;
}

/** Mounts a single confirmation dialog, opened through useConfirm(). */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [question, setQuestion] = useState<Question>({ id: 0, options: null });
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);
  const lastIdRef = useRef(0);
  const mountedRef = useRef(false);

  const settle = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setQuestion((current) => ({ id: current.id, options: null }));
  }, []);
  const cancel = useCallback(() => settle(false), [settle]);

  const confirm = useCallback<Confirm>((nextOptions) => {
    // A new question replaces a pending one, which counts as cancelled.
    resolveRef.current?.(false);
    // A late refusal after unmount (for instance leaving a recipe while export is in flight)
    // cannot show a dialog and must settle immediately without navigating.
    if (!mountedRef.current) {
      resolveRef.current = null;
      return Promise.resolve(false);
    }
    lastIdRef.current += 1;
    setQuestion({ id: lastIdRef.current, options: nextOptions });
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
    });
  }, []);

  // Track mount state across StrictMode remounts and cancel any open question on real unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      resolveRef.current?.(false);
      resolveRef.current = null;
    };
  }, []);

  const { options } = question;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <CancelContext.Provider value={cancel}>
        <ConfirmDialog
          key={question.id}
          open={options !== null}
          title={options?.title ?? ''}
          message={options?.message}
          details={options?.details}
          acknowledgeLabel={options?.acknowledgeLabel}
          confirmLabel={options?.confirmLabel}
          tone={options?.tone}
          onConfirm={() => settle(true)}
          onCancel={cancel}
        />
      </CancelContext.Provider>
    </ConfirmContext.Provider>
  );
}

/** True when rendered inside a ConfirmProvider, used to avoid nesting a second feedback layer. */
// eslint-disable-next-line react-refresh/only-export-components
export function useHasConfirmProvider(): boolean {
  return useContext(ConfirmContext) !== null;
}

/** Asks a question in a dialog; the promise resolves to true only on "Confirm". */
// eslint-disable-next-line react-refresh/only-export-components
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used inside a ConfirmProvider');
  return confirm;
}

/**
 * Cancels the open question, as "Cancel" does. A link in the details of a dialog calls it:
 * the question belongs to the page the admin leaves.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useCancelConfirm(): () => void {
  return useContext(CancelContext);
}

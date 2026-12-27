import { use, createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { UNSAFE_NavigationContext as NavigationContext, useLocation } from 'react-router-dom';
import { createPageTransition } from './pageTransition';
import { pageHistory } from './pageHistory';

type Action = () => void;

interface DeferredPage {
  key: string;
  ready: Promise<void>;
}

function createGuard(
  show: (open: boolean, local?: boolean) => void,
  defer: (page?: DeferredPage) => void,
) {
  let drafts = 0;
  let pending: { action: Action; owner?: symbol; onStay?: Action } | undefined;
  let currentKey: string;
  let replacementKey: string | undefined;
  let preserving = false;
  let ended = false;
  const transition = createPageTransition(block, holdPage);

  // The pending lazy module may resolve before history.go returns. Suspend
  // only the incoming route until the router can process the cancellation.
  function holdPage() {
    let release!: Action;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    defer({ key: currentKey, ready });
    return () => {
      release();
      defer();
    };
  }

  function warnOnExit(event: BeforeUnloadEvent) {
    event.preventDefault();
    // Older browsers also need returnValue. The browser chooses the message.
    event.returnValue = true;
    // Back twice can interrupt a pending inverse traversal with a native
    // prompt. Retry if the browser keeps this document.
    transition.retry();
  }

  function register() {
    drafts++;
    if (!ended) window.addEventListener('beforeunload', warnOnExit);
    pageHistory.dirty = true;
    return () => {
      drafts--;
      if (!drafts) {
        window.removeEventListener('beforeunload', warnOnExit);
        pageHistory.dirty = false;
        // A save may finish while the question is open. Let all layout
        // effects register newer drafts and refresh session callbacks first.
        if (pending)
          queueMicrotask(() => {
            if (!drafts && pending && !pending.owner && pageHistory.onPop === transition.pop)
              answer(true);
          });
      }
    };
  }

  function block(action: Action) {
    if (pending || transition.busy()) return true;
    if (!drafts || ended) return false;
    pending = { action };
    show(true);
    return true;
  }

  function request(action: Action) {
    if (preserving || ended) return action();
    if (!block(action)) transition.leave(action);
  }

  function answer(leave: boolean) {
    const request = pending;
    pending = undefined;
    if (leave && request?.owner) {
      // Pop the confirmation first. Native dialogs restore focus one level
      // at a time, including when the next action unmounts the parent.
      flushSync(() => show(false));
      request.action();
      return;
    }
    show(false);
    if (!leave && !ended && request?.onStay) queueMicrotask(request.onStay);
    if (leave && request) transition.leave(request.action);
  }

  function watchHistory() {
    pageHistory.onPop = transition.pop;
    return () => {
      transition.reset();
      delete pageHistory.onPop;
    };
  }

  return {
    hasDrafts: () => drafts > 0 || !!pending || transition.busy(),
    isPreserving: () => preserving,
    edit(key = currentKey) {
      // Cached fields can mount before the layout commits the new key.
      // Only the outgoing page can cancel its own departure.
      if (drafts && key === currentKey) transition.edit();
    },
    commit(key: string) {
      currentKey = key;
      if (key !== replacementKey) transition.commit();
      replacementKey = undefined;
    },
    register,
    // Another draft can keep this page question open after a form saves.
    // Only declining that same departure can return focus to its trigger.
    deferFocus(restore: Action) {
      if (ended || transition.busy()) return true;
      if (!pending || pending.owner) return false;
      pending.onStay = restore;
      return true;
    },
    discard(owner: symbol, action: Action) {
      if (pending || transition.busy() || ended) return;
      const request = { owner, action };
      pending = request;
      show(true, true);
      // The original file can turn out to be unreadable. Complete only
      // this still unanswered replacement if there is nothing left to lose.
      return () => {
        if (pending !== request) return false;
        answer(true);
        return true;
      };
    },
    cancelDiscard(owner: symbol) {
      if (pending?.owner === owner) answer(false);
    },
    request,
    answer,
    watchHistory,
    // Creation can become editing without leaving the same keyed recipe form.
    preserveDraft(action: Action) {
      transition.preserve(() => {
        preserving = true;
        try {
          action();
          replacementKey = window.history.state?.key;
        } finally {
          preserving = false;
        }
      });
    },
    reload() {
      request(() => {
        window.removeEventListener('beforeunload', warnOnExit);
        window.location.reload();
      });
    },
    endSession() {
      ended = true;
      transition.reset();
      delete pageHistory.onPop;
      if (pending) answer(false);
      window.removeEventListener('beforeunload', warnOnExit);
    },
  };
}

export const UnsavedChangesContext = createContext<ReturnType<typeof createGuard> | null>(null);

/**
 * Only a dirty flag reaches the guard. A local revision also signals changes
 * from controls without a native change event, even on an already dirty form.
 */
export function useUnsavedChanges(dirty: boolean, revision?: unknown) {
  const { key } = useLocation();
  return useDraft(dirty, revision, key);
}

function useDraft(dirty: boolean, revision: unknown, key?: string) {
  const guard = useContext(UnsavedChangesContext);
  useLayoutEffect(() => {
    if (dirty) return guard?.register();
  }, [dirty, guard]);
  useLayoutEffect(() => {
    if (dirty) guard?.edit(key);
  }, [dirty, guard, key, revision]);
  return guard;
}

/** A page exit loses the whole draft. A local action may preserve some or all of it. */
export function useDiscardChanges(dirty: boolean, revision: unknown, item?: number) {
  const guard = useDraft(dirty, revision);
  const [owner] = useState(() => Symbol());
  // A save, a new recipe in the batch or unmounting invalidates an old question.
  useLayoutEffect(() => () => guard?.cancelDiscard(owner), [guard, owner, dirty, revision, item]);
  return (action: Action, destructive = dirty) => {
    if (guard && destructive) return guard.discard(owner, action);
    action();
  };
}

/** Scope the navigation adapter to the authenticated layout, leaving BrowserRouter intact. */
export function useAdminNavigation() {
  // A native close event from a dismissed dialog can arrive after reopening.
  const [question, setQuestion] = useState({ open: false, local: false, id: 0 });
  const [deferred, defer] = useState<DeferredPage>();
  const [guard] = useState(() =>
    createGuard((open, local = false) => {
      setQuestion(({ id }) => ({ open, local, id: open ? id + 1 : id }));
    }, defer),
  );
  const location = useLocation();
  if (deferred && location.key !== deferred.key) use(deferred.ready);
  const context = useContext(NavigationContext);
  useLayoutEffect(() => guard.watchHistory(), [guard]);
  useLayoutEffect(() => guard.commit(location.key), [guard, location.key]);
  // The submit button can be disabled while the question is open. If
  // native focus restoration failed, return to the remaining dialog.
  useLayoutEffect(() => {
    if (!question.open && question.id && document.activeElement === document.body)
      document.querySelector<HTMLButtonElement>('dialog[open] button:enabled')?.focus();
  }, [question]);
  const navigation = useMemo(() => {
    const { navigator } = context;
    return {
      ...context,
      navigator: {
        ...navigator,
        push: (...args: Parameters<typeof navigator.push>) =>
          guard.request(() => navigator.push(...args)),
        replace: (...args: Parameters<typeof navigator.replace>) => {
          // Preserve an active draft, but allow a clean same-address link to
          // change the key and retry a failed page in RouteErrorBoundary.
          // A filter reset may restore the rendered URL before a commit.
          if (
            !guard.isPreserving() &&
            guard.hasDrafts() &&
            args[1] == null &&
            navigator.createHref(args[0]) === navigator.createHref(location)
          )
            return;
          guard.request(() => navigator.replace(...args));
        },
      },
    };
  }, [context, guard, location]);
  return { guard, navigation, question };
}

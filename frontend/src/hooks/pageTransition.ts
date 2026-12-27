type Action = () => void;

interface Restoration {
  release?: Action;
  resume?: Action;
}

/**
 * BrowserRouter has no useBlocker. Its idx moves before popstate, and a lazy
 * page can mount long after the address changes. Keep the mounted entry as
 * origin until React commits the destination or a traversal cancels it.
 */
export function createPageTransition(block: (action: Action) => boolean, hold: () => Action) {
  let origin: number;
  let restoring: Restoration | undefined;
  let departing = false;
  let replaceOrigin: Action | undefined;
  let timer: number | undefined;

  function reset() {
    window.clearTimeout(timer);
    restoring?.release?.();
    restoring = undefined;
    departing = false;
    replaceOrigin = undefined;
  }

  function returned() {
    // A creation can complete while the URL points at a different page.
    // Replace its own entry only if that entry is actually restored.
    const replace = replaceOrigin;
    reset();
    replace?.();
  }

  function goHome() {
    const index = window.history.state?.idx;
    if (Number.isInteger(index) && index !== origin) window.history.go(origin - index);
  }

  function scheduleRestore() {
    // Coalesce traversals at the end of the task. Another Back may already
    // be queued and cancel a synchronous history.go inside popstate.
    window.clearTimeout(timer);
    timer = window.setTimeout(goHome, 0);
  }

  function restore(event: PopStateEvent, pending: Restoration) {
    if (event.state.idx !== origin) {
      event.stopImmediatePropagation();
      scheduleRestore();
      return;
    }
    // A blocked traversal was hidden from the router. A cancelled lazy
    // transition was not, so the router must see the return as well.
    if (!pending.release) event.stopImmediatePropagation();
    returned();
    pending.resume?.();
  }

  function pop(event: PopStateEvent) {
    const index = event.state?.idx;
    if (!Number.isInteger(index) || !Number.isInteger(origin)) return;
    if (restoring) return restore(event, restoring);
    // Once consent has been given, a new traversal supersedes even a replay
    // that has not landed yet. Never keep a target index for a future visit.
    if (index === origin) return returned();
    if (departing) return;
    if (!block(() => window.history.go(index - origin))) {
      departing = true;
      return;
    }
    event.stopImmediatePropagation();
    restoring = {};
    scheduleRestore();
  }

  function leave(action: Action) {
    if (restoring) {
      restoring.resume = () => leave(action);
      return;
    }
    departing = true;
    action();
  }

  return {
    pop,
    leave,
    reset,
    commit() {
      reset();
      origin = window.history.state?.idx;
    },
    busy: () => departing || !!restoring?.resume,
    retry() {
      if (restoring) scheduleRestore();
      else if (departing && window.history.state?.idx === origin) returned();
    },
    edit() {
      if (restoring) {
        // Consent predates this edit. Still return to the original entry
        // and apply any pending replacement of a newly created recipe.
        delete restoring.resume;
        return;
      }
      if (!departing || window.history.state?.idx === origin) return;
      departing = false;
      restoring = { release: hold() };
      goHome();
    },
    preserve(action: Action) {
      if (restoring || departing) replaceOrigin = action;
      else action();
    },
  };
}

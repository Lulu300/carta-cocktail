export interface Hold {
  held: Promise<void>;
  release: () => void;
}

/** `held` resolves once `wait()` is called; `wait()` resolves once `release()` is called. */
export function gate(): Hold & { wait: () => Promise<void> } {
  let markHeld!: () => void;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    markHeld = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    held,
    release,
    wait: () => {
      markHeld();
      return released;
    },
  };
}

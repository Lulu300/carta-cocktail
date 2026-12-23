interface KnownWarning {
  message: string;
  /** The component Vue names in the warning, then those around it up to the one at fault. */
  components: string[];
  /** Properties of the first component, as Vue prints them. */
  props: string[];
}

/**
 * Defects of Scalar (@scalar/api-reference 1.85.0, @scalar/api-client 3.29.2), out of reach of the
 * settings the app gives it. Only Vue's development build prints them. Add a warning here only once
 * its cause is known to be harmless and in Scalar, and remove it when an update of Scalar fixes it.
 */
const KNOWN_WARNINGS: KnownWarning[] = [
  {
    // TraversedEntry always gives SectionContainer a class, but with `omit` (a route inside a tag)
    // SectionContainer renders no element to put it on. The class is empty: no style is lost.
    message:
      '[Vue warn]: Extraneous non-props attributes (class) were passed to component but could not be automatically inherited because component renders fragment or text or teleport root nodes.',
    components: ['SectionContainer', 'Lazy', 'TraversedEntry'],
    props: ['class=""', 'omit=true'],
  },
  {
    // RequestAuthTab gives a string, which the TypeScript type of the property allows and its
    // compiled declaration does not. Vue only warns: the border is applied. The component in
    // between, a table row, has no name.
    message:
      '[Vue warn]: Invalid prop: type check failed for prop "containerClass". Expected Object | Function, got String with value "border-t".',
    components: ['RequestAuthDataTableInput', 'Anonymous', 'RequestAuthTab'],
    props: ['containerClass="border-t"'],
  },
];

const COMPONENT = /^ at <(\w+)/;

/** Vue passes the message, a line break, then the components, each followed by its properties. */
function isKnownWarning([message, lineBreak, ...trace]: unknown[]): boolean {
  if (lineBreak !== '\n') return false;
  const parts = trace.filter((part) => typeof part === 'string');
  const components = parts.flatMap((part) => COMPONENT.exec(part)?.[1] ?? []);
  const firstProps = parts.slice(1, parts.indexOf('\n'));
  return KNOWN_WARNINGS.some(
    (known) =>
      known.message === message &&
      known.components.every((component, index) => component === components[index]) &&
      known.props.every((prop) => firstProps.includes(prop)),
  );
}

const unexpectedMessages: string[] = [];

/**
 * Leaves the known warnings of the API viewer out of the console. Any other warning or error is
 * still printed, and kept for takeUnexpectedMessages() so that a test can fail on it: the one
 * running when it reads them, not always the one that caused them.
 * Returns the function that gives the console back: from then on, everything is printed and
 * nothing is kept.
 */
export function watchViewerConsole(): () => void {
  const { warn, error } = console;
  console.warn = (...args: unknown[]) => {
    if (isKnownWarning(args)) return;
    unexpectedMessages.push(`warn: ${String(args[0])}`);
    warn(...args);
  };
  console.error = (...args: unknown[]) => {
    unexpectedMessages.push(`error: ${String(args[0])}`);
    error(...args);
  };
  return () => Object.assign(console, { warn, error });
}

/** The messages reported since the last call. */
export function takeUnexpectedMessages(): string[] {
  return unexpectedMessages.splice(0);
}

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { takeUnexpectedMessages, watchViewerConsole } from './viewerConsole';

const EXTRANEOUS_CLASS =
  '[Vue warn]: Extraneous non-props attributes (class) were passed to component but could not be automatically inherited because component renders fragment or text or teleport root nodes.';
const CONTAINER_CLASS =
  '[Vue warn]: Invalid prop: type check failed for prop "containerClass". Expected Object | Function, got String with value "border-t".';

/** The arguments Vue gives console.warn: each component is its name, then its properties. */
function vueWarning(message: string, ...components: [string, ...unknown[]][]): unknown[] {
  return [
    message,
    ...components.flatMap(([name, ...props]) => ['\n', ` at <${name}`, ...props, '>']),
  ];
}

const SECTION_CONTAINER: [string, ...unknown[]] = [
  'SectionContainer',
  'key=0',
  'class=""',
  'omit=true',
];
const AUTH_INPUT: [string, ...unknown[]] = [
  'RequestAuthDataTableInput',
  'canReset=false',
  'containerClass="border-t"',
  'environment=',
  { color: '#FFFFFF' },
  ' ...',
];

describe('watchViewerConsole', () => {
  const printed = { warn: vi.fn(), error: vi.fn() };
  let original: Pick<Console, 'warn' | 'error'>;
  let stopWatching: () => void;

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(printed.warn);
    vi.spyOn(console, 'error').mockImplementation(printed.error);
    original = { warn: console.warn, error: console.error };
    stopWatching = watchViewerConsole();
  });

  afterEach(() => {
    stopWatching();
    takeUnexpectedMessages();
    vi.restoreAllMocks();
    printed.warn.mockClear();
    printed.error.mockClear();
  });

  it.each([
    [
      'the empty class of a route inside a tag',
      vueWarning(EXTRANEOUS_CLASS, SECTION_CONTAINER, ['Lazy'], ['TraversedEntry'], ['Tag']),
    ],
    [
      'the border of a credential field',
      vueWarning(CONTAINER_CLASS, AUTH_INPUT, ['Anonymous'], ['RequestAuthTab'], ['DataTable']),
    ],
  ])('leaves out %s', (_name, warning) => {
    console.warn(...warning);

    expect(printed.warn).not.toHaveBeenCalled();
    expect(takeUnexpectedMessages()).toEqual([]);
  });

  it.each([
    ['a message that is not from Vue', ['Something broke']],
    ['a known message without its components', [EXTRANEOUS_CLASS]],
    [
      'another attribute',
      vueWarning(
        EXTRANEOUS_CLASS.replace('(class)', '(class, id)'),
        SECTION_CONTAINER,
        ['Lazy'],
        ['TraversedEntry'],
      ),
    ],
    [
      'a class that is lost',
      vueWarning(
        EXTRANEOUS_CLASS,
        ['SectionContainer', 'key=0', 'class="pt-12!"', 'omit=true'],
        ['Lazy', 'class=""'],
        ['TraversedEntry'],
      ),
    ],
    [
      'a known message about another component',
      vueWarning(EXTRANEOUS_CLASS, ['Operation', 'class=""', 'omit=true'], SECTION_CONTAINER),
    ],
    [
      'a known message caused by another component',
      vueWarning(CONTAINER_CLASS, AUTH_INPUT, ['Anonymous'], ['OAuth2'], ['RequestAuthTab']),
    ],
    [
      'another value',
      vueWarning(
        CONTAINER_CLASS.replace('border-t', 'border-r-0'),
        AUTH_INPUT,
        ['Anonymous'],
        ['RequestAuthTab'],
      ),
    ],
  ])('prints and reports %s', (_name, warning) => {
    console.warn(...warning);

    expect(printed.warn).toHaveBeenCalledExactlyOnceWith(...warning);
    expect(takeUnexpectedMessages()).toEqual([`warn: ${String(warning[0])}`]);
  });

  it('prints and reports every error, even with the text of a known warning', () => {
    const known = vueWarning(EXTRANEOUS_CLASS, SECTION_CONTAINER, ['Lazy'], ['TraversedEntry']);
    const failure = new Error('Cannot render');
    console.error(...known);
    console.error(failure);

    expect(printed.error.mock.calls).toEqual([known, [failure]]);
    expect(takeUnexpectedMessages()).toEqual([
      `error: ${EXTRANEOUS_CLASS}`,
      'error: Error: Cannot render',
    ]);
  });

  it('reports a message once', () => {
    console.warn('first');

    expect(takeUnexpectedMessages()).toEqual(['warn: first']);
    expect(takeUnexpectedMessages()).toEqual([]);
  });

  it('gives both functions of the console back, then prints everything and reports nothing', () => {
    const known = vueWarning(EXTRANEOUS_CLASS, SECTION_CONTAINER, ['Lazy'], ['TraversedEntry']);
    expect(console.warn).not.toBe(original.warn);
    expect(console.error).not.toBe(original.error);

    stopWatching();

    expect(console.warn).toBe(original.warn);
    expect(console.error).toBe(original.error);
    console.warn(...known);
    console.error('late');
    expect(printed.warn).toHaveBeenCalledExactlyOnceWith(...known);
    expect(printed.error).toHaveBeenCalledExactlyOnceWith('late');
    expect(takeUnexpectedMessages()).toEqual([]);
  });
});

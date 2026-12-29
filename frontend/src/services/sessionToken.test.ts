import { expect, it, vi } from 'vitest';
import {
  clearSessionToken,
  readSessionToken,
  sessionGeneration,
  storeSessionToken,
} from './sessionToken';

it('keeps a document-local generation through rotation and ends it even on a same-account login', () => {
  storeSessionToken('first');
  const first = sessionGeneration;
  storeSessionToken('rotated');
  readSessionToken();
  expect(sessionGeneration).toBe(first);
  clearSessionToken('rotated');
  storeSessionToken('rotated');
  expect(sessionGeneration).not.toBe(first);
  const next = sessionGeneration;
  localStorage.setItem('token', 'replacement');
  readSessionToken();
  expect(sessionGeneration).not.toBe(next);
  const external = sessionGeneration;
  readSessionToken();
  expect(sessionGeneration).toBe(external);
});

function denied(): never {
  throw new DOMException('Storage denied', 'SecurityError');
}

it.each([null, ''])('accepts an absent key on recheck after removal fails (%s)', (absent) => {
  const previous = 'first';
  vi.mocked(localStorage.getItem).mockReturnValueOnce(previous).mockReturnValueOnce(absent);
  vi.mocked(localStorage.removeItem).mockImplementationOnce(denied);
  clearSessionToken(previous);
  expect(vi.mocked(localStorage.removeItem).mock.calls.length).toBe(1);
  expect(vi.mocked(localStorage.setItem).mock.calls.length).toBe(0);
  expect(readSessionToken() === null).toBe(true);
  storeSessionToken('next');
  expect(localStorage.getItem('token') === 'next').toBe(true);
});

it('does not write when the ownership recheck is denied', () => {
  localStorage.setItem('token', 'first');
  const expected = readSessionToken();
  vi.mocked(localStorage.setItem).mockClear();
  vi.mocked(localStorage.removeItem).mockImplementationOnce(() => {
    vi.mocked(localStorage.getItem).mockImplementationOnce(denied);
    denied();
  });
  clearSessionToken(expected);
  expect(vi.mocked(localStorage.setItem).mock.calls.length).toBe(0);
  expect(localStorage.getItem('token') === expected).toBe(true);
  expect(readSessionToken() === null).toBe(true);
});

it('checks ownership again before writing an empty value', () => {
  localStorage.setItem('token', 'first');
  const expected = readSessionToken();
  vi.mocked(localStorage.removeItem).mockImplementationOnce(() => {
    localStorage.setItem('token', 'other');
    denied();
  });
  clearSessionToken(expected);
  expect(localStorage.getItem('token') === 'other').toBe(true);
  expect(readSessionToken() === null).toBe(true);
});

it('leaves storage alone when the session cannot be verified', () => {
  localStorage.setItem('token', 'first');
  const expected = readSessionToken();
  vi.mocked(localStorage.getItem).mockImplementationOnce(denied);
  clearSessionToken(expected);
  vi.mocked(localStorage.getItem).mockReset();
  expect(localStorage.getItem('token') === 'first').toBe(true);
  expect(readSessionToken() === null).toBe(true);
});

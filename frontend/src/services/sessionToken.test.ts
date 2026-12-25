import { expect, it, vi } from 'vitest';
import { clearSessionToken, readSessionToken } from './sessionToken';

function denied(): never {
  throw new DOMException('Storage denied', 'SecurityError');
}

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

import i18next from 'i18next';
import { prisma } from '../lib/prisma';

/**
 * Situations index.test.ts asks of the server it starts, through SERVER_DOUBLE. This file is
 * preloaded in that child process only (`node --import`), so src/index.ts itself runs unchanged.
 */
export type ServerDouble =
  'i18n-rejects' | 'disconnect-rejects' | 'disconnect-hangs' | 'disconnect-waits-for-sigint';

/** Shutdown delay the test does not wait for: it is printed, then shortened. */
const LONG_DELAY_MS = 10_000;
const SHORTENED_DELAY_MS = 200;

const doubles: Record<ServerDouble, () => void> = {
  // i18next 27.2.10 never rejects this promise: this only shows that the startup awaits it
  'i18n-rejects': () => {
    i18next.init = () => Promise.reject(new Error('simulated i18n failure'));
  },
  'disconnect-rejects': () => {
    prisma.$disconnect = () => Promise.reject(new Error('simulated disconnect failure'));
  },
  'disconnect-hangs': () => {
    prisma.$disconnect = () => new Promise<void>(() => {});
    // Still a real timer: whether it keeps the process alive is part of what the test checks
    const realSetTimeout = globalThis.setTimeout;
    const shortened = (callback: () => void, delay?: number) => {
      if (delay !== LONG_DELAY_MS) return realSetTimeout(callback, delay);
      console.log(`[double] ${delay} ms timer shortened`);
      return realSetTimeout(callback, SHORTENED_DELAY_MS);
    };
    globalThis.setTimeout = shortened as typeof setTimeout;
  },
  // Holds the shutdown open until the second signal has reached the server. index.ts has
  // registered its own SIGINT listener by then, so it runs before this one.
  'disconnect-waits-for-sigint': () => {
    const disconnect = prisma.$disconnect.bind(prisma);
    prisma.$disconnect = async () => {
      console.log('[double] disconnect called');
      await new Promise<void>((resolve) => process.once('SIGINT', () => resolve()));
      await disconnect();
    };
  },
};

doubles[process.env.SERVER_DOUBLE as ServerDouble]();

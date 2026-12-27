import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const STYLESHEET_PATH = join(import.meta.dirname, '../index.css');

/** Reads frontend/src/index.css from disk (Vitest hands imported CSS over empty). */
export function readIndexStylesheet(): string {
  return readFileSync(STYLESHEET_PATH, 'utf-8');
}

/** Extracts the brace-delimited CSS block starting at `marker`. */
export function readBraceBlock(source: string, marker: string): string {
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`Missing ${marker} block in index.css`);
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`Unclosed ${marker} block in index.css`);
}

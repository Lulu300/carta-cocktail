import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Contrast of the design tokens of index.css (WCAG 2.x), in both themes: every text pair
 * at AA (4.5:1) at least, and the outlines of fields and controls at 3:1 (WCAG 1.4.11).
 * jsdom computes no colors: this reads the values written in the stylesheet.
 */

type Tokens = Record<string, string>;

// Read from the disk: Vitest hands an imported stylesheet over empty.
const css = readFileSync(join(import.meta.dirname, 'index.css'), 'utf-8');

const AA_TEXT = 4.5;
const NON_TEXT = 3;

type Rgb = [number, number, number];

/** The `--color-*` declarations of the first block that follows `selector`. */
function readColors(selector: string): Tokens {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`No ${selector} block in index.css`);
  const block = css.slice(start, css.indexOf('}', start));
  const tokens: Tokens = {};
  for (const [, name = '', value = ''] of block.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/gi)) {
    tokens[name] = value.toLowerCase();
  }
  return tokens;
}

const dark = readColors('@theme');
const light = { ...dark, ...readColors(":root[data-theme='light']") };
const onMedia = readColors(":root[data-theme='light'] .on-media");

function channels(hex: string): Rgb {
  return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)) as Rgb;
}

/** The color of a token, as red, green and blue channels. */
function color(tokens: Tokens, name: string): Rgb {
  const hex = tokens[name];
  if (!hex) throw new Error(`No --color-${name} in index.css`);
  return channels(hex);
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: Rgb, background: Rgb): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

/** A color at `opacity` over a background, as `bg-accent/12` draws it. */
function blend(front: Rgb, back: Rgb, opacity: number): Rgb {
  return front.map((channel, index) => channel * opacity + back[index]! * (1 - opacity)) as Rgb;
}

// [text, background]: every pair the components draw.
const TEXT_PAIRS: [string, string][] = [
  ['fg', 'canvas'],
  ['fg', 'surface'],
  ['fg', 'surface-2'],
  ['fg-soft', 'canvas'],
  ['fg-soft', 'surface'],
  ['fg-muted', 'canvas'],
  ['fg-muted', 'surface'],
  ['fg-muted', 'surface-2'],
  ['accent', 'canvas'],
  ['accent', 'surface'],
  ['on-accent', 'accent'],
  ['on-accent', 'accent-hover'],
  ['danger', 'surface'],
  ['success', 'surface'],
  ['warning', 'surface'],
  ['info', 'surface'],
];

// The tinted Badge and Alert tones: text on its own color at 10 or 12 % over the surface.
const TINTED_TONES: [string, number][] = [
  ['accent', 0.12],
  ['danger', 0.1],
  ['success', 0.1],
  ['warning', 0.1],
  ['info', 0.1],
];

describe.each([
  ['dark', dark],
  ['light', light],
])('%s theme tokens', (_name, tokens) => {
  it.each(TEXT_PAIRS)('%s on %s reaches AA', (text, background) => {
    expect(contrast(color(tokens, text), color(tokens, background))).toBeGreaterThanOrEqual(
      AA_TEXT,
    );
  });

  it.each(TINTED_TONES)('%s on its %s tint reaches AA', (tone, opacity) => {
    const tint = blend(color(tokens, tone), color(tokens, 'surface'), opacity);
    expect(contrast(color(tokens, tone), tint)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(['canvas', 'surface'])('line-strong stands out at 3:1 on %s', (background) => {
    expect(
      contrast(color(tokens, 'line-strong'), color(tokens, background)),
    ).toBeGreaterThanOrEqual(NON_TEXT);
  });
});

describe('pill over a photo (Badge onMedia)', () => {
  it('keeps the dark values in the light theme', () => {
    expect(Object.keys(onMedia).length).toBeGreaterThan(0);
    for (const [name, value] of Object.entries(onMedia)) {
      expect({ [name]: value }).toEqual({ [name]: dark[name] });
    }
  });

  it('stays readable on a white photo under its 90 % background', () => {
    const pill = blend(color(dark, 'canvas'), [255, 255, 255], 0.9);
    expect(contrast(color(dark, 'fg'), pill)).toBeGreaterThanOrEqual(AA_TEXT);
  });
});

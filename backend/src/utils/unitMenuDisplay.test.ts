import { describe, it, expect } from 'vitest';
import { defaultMenuDisplay } from './unitMenuDisplay';

describe('defaultMenuDisplay', () => {
  it('should keep the abbreviation of a unit converted to ml, 0 included', () => {
    expect(defaultMenuDisplay(10)).toBe('ABBREVIATION');
    expect(defaultMenuDisplay(0)).toBe('ABBREVIATION');
  });

  it('should write the name of a unit that is not converted', () => {
    expect(defaultMenuDisplay(null)).toBe('NAME');
    expect(defaultMenuDisplay(undefined)).toBe('NAME');
  });
});

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import PageTitle from './PageTitle';

describe('PageTitle', () => {
  it('is the level 1 heading, in the title font and the text color', () => {
    render(<PageTitle className="mb-6">Cocktails</PageTitle>);

    const title = screen.getByRole('heading', { level: 1, name: 'Cocktails' });
    expect(title).toHaveClass('font-serif', 'text-title', 'font-semibold', 'text-fg', 'mb-6');
    expect(title.className).not.toMatch(/accent/);
  });
});

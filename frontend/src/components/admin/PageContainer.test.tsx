import { describe, expect, it } from 'vitest';
import { render, screen } from '../../test/test-utils';
import PageContainer from './PageContainer';

describe('PageContainer', () => {
  it('holds a form in a 48rem column that starts at the left edge', () => {
    render(
      <PageContainer width="form">
        <h1>Settings</h1>
      </PageContainer>,
    );
    const column = screen.getByRole('heading', { name: 'Settings' }).parentElement;

    expect(column).toHaveClass('max-w-3xl');
    expect(column).not.toHaveClass('mx-auto');
  });

  it('lets a list use the whole width', () => {
    render(
      <PageContainer width="list">
        <h1>Bottles</h1>
      </PageContainer>,
    );
    const column = screen.getByRole('heading', { name: 'Bottles' }).parentElement;

    expect(column).toHaveClass('w-full');
    expect(column?.className).not.toMatch(/max-w-/);
  });
});

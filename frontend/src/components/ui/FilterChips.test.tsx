import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FilterChips from './FilterChips';

const options = [
  { value: 'all', label: 'All' },
  { value: 'low', label: 'Low stock', count: 2 },
] as const;

describe('FilterChips', () => {
  it('names the group, marks the picked filter and shows the counts', () => {
    render(
      <FilterChips label="Availability" options={[...options]} value="low" onChange={vi.fn()} />,
    );

    const group = screen.getByRole('group', { name: 'Availability' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Low stock (2)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('reports the filter clicked', async () => {
    const onChange = vi.fn();
    render(
      <FilterChips label="Availability" options={[...options]} value="all" onChange={onChange} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Low stock (2)' }));

    expect(onChange).toHaveBeenCalledWith('low');
  });
});

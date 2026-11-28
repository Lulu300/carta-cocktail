import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import TagList from './TagList';

describe('TagList', () => {
  it('shows one badge per tag, a repeated tag included', () => {
    render(<TagList tags="rum, mint, rum" />);
    expect(screen.getAllByText('rum')).toHaveLength(2);
    expect(screen.getByText('mint')).toBeInTheDocument();
  });

  it('writes the tags as one line of muted text, separated by middle dots', () => {
    const { container } = render(<TagList tags="sour, citrus" />);

    expect(container.firstChild).toHaveTextContent('sour · citrus');
    expect(container.firstChild).toHaveClass('text-fg-muted');
    expect(container.innerHTML).not.toMatch(/accent|rounded/);
  });

  it('renders nothing without tags', () => {
    const { container } = render(<TagList tags=" , " />);
    expect(container).toBeEmptyDOMElement();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '../../test/test-utils';
import userEvent from '@testing-library/user-event';
import Button from './Button';
import { buttonClasses } from './buttonClasses';

describe('Button', () => {
  it('defaults to type="button" with the primary medium style', () => {
    render(<Button>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass(
      'bg-accent',
      'text-on-accent',
      'rounded-control',
      'px-4',
      'min-h-11',
    );
  });

  it('keeps the brass for the primary action: secondary and ghost use the text colors', () => {
    render(
      <>
        <Button variant="secondary">Import</Button>
        <Button variant="ghost">Export</Button>
      </>,
    );
    const secondary = screen.getByRole('button', { name: 'Import' });
    const ghost = screen.getByRole('button', { name: 'Export' });

    expect(secondary).toHaveClass('border-line-strong', 'text-fg');
    expect(ghost).toHaveClass('text-fg-muted');
    for (const button of [secondary, ghost]) {
      // The focus ring is the only brass left
      expect(button.className.replace('focus-visible:outline-accent', '')).not.toMatch(/accent/);
    }
  });

  it('keeps an explicit type', () => {
    render(<Button type="submit">Send</Button>);
    expect(screen.getByRole('button', { name: 'Send' })).toHaveAttribute('type', 'submit');
  });

  it('applies the variant and size classes', () => {
    render(
      <Button variant="danger" size="sm" className="w-full">
        Delete
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button).toHaveClass('text-danger', 'px-3', 'min-h-9', 'w-full');
  });

  it('disables the button and shows a spinner while loading', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(within(button).getByText('Loading...')).toBeInTheDocument();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('does not render a spinner by default', () => {
    render(<Button>Save</Button>);
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-busy');
  });

  it('gives a link the look of a button', () => {
    expect(
      buttonClasses({ variant: 'secondary', size: 'sm', className: 'mt-2' }).split(' '),
    ).toEqual(expect.arrayContaining(['border-line-strong', 'min-h-9', 'mt-2']));
  });
});

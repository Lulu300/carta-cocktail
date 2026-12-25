import { describe, it, expect, afterEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { useConfirm } from '../../contexts/ConfirmContext';
import { toast } from '../ui/ToastStore';
import AdminFeedback from './AdminFeedback';

function FeedbackProbe() {
  const confirm = useConfirm();
  return (
    <div>
      <button type="button" onClick={() => void confirm({ title: 'Delete item?' })}>
        Ask confirm
      </button>
      <button type="button" onClick={() => toast.error(new Error('Export failed'))}>
        Show error
      </button>
    </div>
  );
}

afterEach(() => {
  clearToasts();
});

describe('AdminFeedback', () => {
  it('mounts ConfirmProvider and Toaster when none is present above it', async () => {
    const user = userEvent.setup();
    render(
      <AdminFeedback>
        <FeedbackProbe />
      </AdminFeedback>,
    );

    await user.click(screen.getByRole('button', { name: 'Ask confirm' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete item?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show error' }));
    expect(await screen.findByText('Export failed')).toBeInTheDocument();
  });

  it('reuses the ancestor provider without mounting a second Toaster', async () => {
    const user = userEvent.setup();
    const { container } = renderWithFeedback(
      <AdminFeedback>
        <FeedbackProbe />
      </AdminFeedback>,
    );

    expect(container.querySelectorAll('[data-toaster]')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Show error' }));
    expect(await screen.findAllByText('Export failed')).toHaveLength(1);
  });
});

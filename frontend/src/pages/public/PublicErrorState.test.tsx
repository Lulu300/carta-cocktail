import { describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '../../test/test-utils';
import { AppProviders } from '../../test/appProviders';
import NotFoundState from './NotFoundState';
import PublicErrorState from './PublicErrorState';

describe('PublicErrorState', () => {
  it('announces the title of a load error alone, not its retry button', async () => {
    const onRetry = vi.fn();
    render(
      <AppProviders>
        <PublicErrorState
          loadErrorTitle="Menu could not be loaded"
          onRetry={onRetry}
          isRetrying={false}
        />
      </AppProviders>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/^Menu could not be loaded$/);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('NotFoundState', () => {
  it('announces the title of a missing page alone, not its link', () => {
    render(<NotFoundState title="Menu not found" linkTo="/" linkLabel="All menus" />);

    expect(screen.getByRole('alert')).toHaveTextContent(/^Menu not found$/);
    expect(screen.getByRole('link', { name: 'All menus' })).toBeInTheDocument();
  });
});

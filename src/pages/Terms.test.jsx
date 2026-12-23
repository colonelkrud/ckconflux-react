import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import App from '../App';

it('shows the current moderation bot and both reporting contacts on /terms', () => {
  window.history.replaceState({}, '', '/terms');
  render(<App />);

  const reporting = screen.getByRole('heading', { name: 'Reporting Abuse and GDPR Requests' }).closest('section');
  expect(reporting).toHaveTextContent('@moderation-bot:ckconflux.com');
  expect(document.body).not.toHaveTextContent('@draupnir:ckconflux.com');

  const contacts = within(reporting).getAllByRole('link', { name: 'abuse@mg.ckconflux.com' });
  expect(contacts).toHaveLength(2);
  for (const contact of contacts) {
    expect(contact).toHaveAttribute('href', 'mailto:abuse@mg.ckconflux.com');
  }
});

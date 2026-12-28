// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { MockClient } from '@medplum/mock';
import { MedplumProvider } from '@medplum/react-hooks';
import type { JSX } from 'react';
import { act, fireEvent, render, screen, waitFor } from '../test-utils/render';
import { NewProjectForm } from './NewProjectForm';
import { vi } from 'vitest';

describe('NewProjectForm', () => {
  function setup(ui: JSX.Element): void {
    render(ui, ({ children }) => <MedplumProvider medplum={new MockClient()}>{children}</MedplumProvider>);
  }

  test('renders country pack choices', async () => {
    setup(<NewProjectForm login="test-login" handleAuthResponse={vi.fn()} />);

    expect(screen.getByLabelText('Project Name', { exact: false })).toBeInTheDocument();
    expect(screen.getByLabelText('Country Pack', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Kenya')).toBeInTheDocument();
    expect(screen.getByText('Uganda (Placeholder)')).toBeInTheDocument();
  });

  test('submits selected country pack', async () => {
    const medplum = new MockClient();
    medplum.startNewProject = vi.fn(async () => ({ login: 'test-login', code: 'test-code' }));
    const handleAuthResponse = vi.fn();

    render(<NewProjectForm login="test-login" handleAuthResponse={handleAuthResponse} />, ({ children }) => (
      <MedplumProvider medplum={medplum}>{children}</MedplumProvider>
    ));

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Project Name', { exact: false }), { target: { value: 'Afiax Kenya' } });
    });

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Country Pack', { exact: false }), { target: { value: 'kenya' } });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create Project' }));
    });

    await waitFor(() =>
      expect(medplum.startNewProject).toHaveBeenCalledWith({
        login: 'test-login',
        projectName: 'Afiax Kenya',
        countryPack: 'kenya',
      })
    );
    expect(handleAuthResponse).toHaveBeenCalledWith({ login: 'test-login', code: 'test-code' });
  });
});

import { MantineProvider } from '@mantine/core';
import { MedplumProvider } from '@medplum/react';
import { act, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { MemoryRouter } from 'react-router';
import { createOfflineClient } from '../offline/client';
import { VisitsPage } from './VisitsPage';

test('Shows the next visit and past visits', async () => {
  const medplum = await createOfflineClient();
  await act(async () => {
    render(
      <MemoryRouter>
        <MedplumProvider medplum={medplum}>
          <MantineProvider>
            <Suspense fallback="Loading">
              <VisitsPage />
            </Suspense>
          </MantineProvider>
        </MedplumProvider>
      </MemoryRouter>
    );
  });
  expect(await screen.findByText('Coming up')).toBeInTheDocument();
  expect(screen.getAllByText('Diabetes clinic review')).toHaveLength(2);
  expect(screen.getByText('booked')).toBeInTheDocument();
});

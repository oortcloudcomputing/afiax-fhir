import { Alert, Button, Stack, TextInput, Title } from '@mantine/core';
import { normalizeErrorString } from '@medplum/core';
import { Document, Form } from '@medplum/react';
import type { JSX } from 'react';
import { useState } from 'react';

type Status = 'idle' | 'asking' | 'pending' | 'paid' | 'failed';

/** Turns 0712 345 678 or +254 712 345 678 into 254712345678, as M-Pesa expects. */
export function toMpesaNumber(phone: string): string | undefined {
  const digits = phone.replaceAll(/\D/g, '').replace(/^0/, '254');
  return /^254[17]\d{8}$/.test(digits) ? digits : undefined;
}

export function PayPage(): JSX.Element {
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string>();

  async function pay(formData: Record<string, string>): Promise<void> {
    const phone = toMpesaNumber(formData.phone);
    if (!phone) {
      setError('Enter a Safaricom number, such as 0712 345 678.');
      return;
    }
    setError(undefined);
    setStatus('asking');
    const response = await fetch('/payments/pay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item: 'consultation', phone }), // Your server decides the price
    });
    if (!response.ok) {
      throw new Error('We could not reach M-Pesa. You have not been charged.');
    }
    const { order } = await response.json();
    setStatus('pending');
    for (let i = 0; i < 40; i++) {
      await new Promise((done) => setTimeout(done, 3000));
      const result = await fetch(`/payments/orders/${order}`).then((r) => r.json());
      if (result.status !== 'pending') {
        setStatus(result.status);
        return;
      }
    }
    throw new Error('We have not heard from M-Pesa yet. Check your messages before you pay again.');
  }

  return (
    <Document width={500}>
      <Title mb="lg">Pay for your visit</Title>
      <Form
        onSubmit={(data) =>
          pay(data).catch((err) => {
            setStatus('idle');
            setError(normalizeErrorString(err));
          })
        }
      >
        <Stack>
          <TextInput name="phone" label="M-Pesa number" type="tel" placeholder="0712 345 678" required error={error} />
          <Button type="submit" loading={status === 'asking'} disabled={status === 'pending' || status === 'paid'}>
            Pay with M-Pesa
          </Button>
          {status === 'pending' && <Alert color="blue">Check your phone, and enter your M-Pesa PIN.</Alert>}
          {status === 'paid' && <Alert color="green">Asante. We have received your payment.</Alert>}
          {status === 'failed' && <Alert color="red">The payment did not go through. You can try again.</Alert>}
        </Stack>
      </Form>
    </Document>
  );
}

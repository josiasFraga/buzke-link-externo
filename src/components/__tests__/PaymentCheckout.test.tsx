import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PaymentCheckout from '../PaymentCheckout';
import useAuthStore from '../../store/authStore';
import { Appointment, Service } from '../../types';

vi.mock('../../lib/public-api', () => ({
  buildPublicApiUrl: (path: string) => `https://api.test${path}`,
}));

const service: Service = {
  id: '10',
  companyId: '20',
  name: 'Quadra de teste',
  description: 'Servico para teste',
  duration: '01:00:00',
  price: 100,
};

const appointment: Appointment = {
  serviceId: '10',
  date: '2026-11-05',
  timeSlot: '07:00',
  customerName: 'Cliente Teste',
  customerEmail: 'cliente@teste.com',
  payment: {
    paymentId: 57,
    required: true,
    amount: 100,
    gateway: 'pagbank',
    acceptedMethods: ['pix', 'cartao'],
  },
};

function mockPaymentResponse(body: object, status = 200) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/user-credit-cards')) {
      return new Response(JSON.stringify([{ id: 42, bandeira: 'visa', ultimos_digitos: '2097', gateway: 'pagbank' }]));
    }
    if (url.includes('/payments/pay-appointments')) {
      return new Response(JSON.stringify(body), { status });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
}

async function submitSavedCard() {
  fireEvent.change(screen.getByRole('textbox', { name: 'CPF' }), { target: { value: '12345678909' } });
  fireEvent.click(screen.getByRole('button', { name: /Cartão\s*Pagamento por cartão de crédito/ }));
  fireEvent.click(await screen.findByRole('button', { name: /visa\s*Final 2097/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'CVV do cartão salvo' }), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));
}

describe('PaymentCheckout', () => {
  beforeEach(() => {
    useAuthStore.setState({
      token: 'test-token',
      isAuthenticated: true,
      user: {
        id: 1,
        nome: 'Cliente Teste',
        email: 'cliente@teste.com',
        usuario: 'cliente',
        img: null,
        telefone: '11999999999',
        telefone_validado: 1,
        telefone_ddi: '55',
        pais: 'Brasil',
        cliente_id: 1,
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['PENDING', 'AWAITING_RISK_ANALYSIS', 'DECLINED', null])(
    'nao confirma agendamento com resposta HTTP 200 e pagamento %s',
    async (paymentStatus) => {
      mockPaymentResponse({ id: 57, payment_status: paymentStatus, appointment_status: 'awaiting_payment' });
      const onPaymentComplete = vi.fn();
      render(<PaymentCheckout appointment={appointment} service={service} onPaymentComplete={onPaymentComplete} />);

      await submitSavedCard();

      expect(await screen.findByText(/Pagamento (ainda )?não confirmado/)).toBeInTheDocument();
      expect(onPaymentComplete).not.toHaveBeenCalled();
    }
  );

  it('so confirma quando o backend retorna agendamento confirmado', async () => {
    mockPaymentResponse({ id: 57, payment_status: 'PAID', appointment_status: 'confirmed' });
    const onPaymentComplete = vi.fn();
    render(<PaymentCheckout appointment={appointment} service={service} onPaymentComplete={onPaymentComplete} />);

    await submitSavedCard();

    await waitFor(() => expect(onPaymentComplete).toHaveBeenCalledWith(
      expect.objectContaining({ paymentStatus: 'PAID', appointmentStatus: 'confirmed' })
    ));
  });

  it('exibe o erro de troca de metodo sem confirmar o agendamento', async () => {
    mockPaymentResponse({ message: 'Este pagamento já possui uma cobrança ativa em outra forma de pagamento.' }, 400);
    const onPaymentComplete = vi.fn();
    render(<PaymentCheckout appointment={appointment} service={service} onPaymentComplete={onPaymentComplete} />);

    await submitSavedCard();

    expect(await screen.findByText(/já possui uma cobrança ativa/)).toBeInTheDocument();
    expect(onPaymentComplete).not.toHaveBeenCalled();
  });
});

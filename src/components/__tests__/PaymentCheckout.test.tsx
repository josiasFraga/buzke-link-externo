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
    delete window.PagSeguro;
    vi.restoreAllMocks();
  });

  it.each([
    { gateway: 'pagbank', failure: null },
    { gateway: null, failure: null },
    { gateway: null, failure: 'key' },
    { gateway: 'pagbank', failure: 'encryption' },
  ])('prepara cartão novo com gateway $gateway e falha $failure', async ({ gateway, failure }) => {
    const encryptCard = vi.fn().mockReturnValue(
      failure === 'encryption' ? { hasErrors: true } : { encryptedCard: 'ciphertext' }
    );
    window.PagSeguro = { encryptCard };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/user-credit-cards')) return new Response('[]');
      if (url.includes('/addresses/ufs')) return new Response('[]');
      if (url.includes('/addresses/cities/')) return new Response('[]');
      if (url.includes('/addresses/get-by-postal-code')) {
        return new Response(JSON.stringify({ cep: '01310000', logradouro: 'Rua Teste', bairro: 'Centro', localidade: 'São Paulo', uf: 'SP' }));
      }
      if (url.includes('/pagbank-public-key')) {
        return failure === 'key'
          ? new Response(JSON.stringify({ message: 'Chave indisponível' }), { status: 400 })
          : new Response(JSON.stringify({ public_key: 'card-key' }));
      }
      if (url.includes('/payments/pay-appointments')) {
        return new Response(JSON.stringify({ id: 57, payment_status: 'PAID', appointment_status: 'confirmed' }));
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    render(<PaymentCheckout appointment={{ ...appointment, payment: { ...appointment.payment!, gateway } }} service={service} onPaymentComplete={vi.fn()} />);

    fireEvent.change(screen.getByRole('textbox', { name: 'CPF' }), { target: { value: '12345678909' } });
    fireEvent.click(screen.getByRole('button', { name: /Cartão\s*Pagamento por cartão de crédito/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Número do cartão' }), { target: { value: '4111111111111111' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome impresso' }), { target: { value: 'Cliente Teste' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Validade' }), { target: { value: '1230' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'CVV' }), { target: { value: '123' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'CPF do titular' }), { target: { value: '12345678909' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'CEP' }), { target: { value: '01310000' } });
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Endereço' })).toHaveValue('Rua Teste'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Número' }), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));

    if (failure) {
      expect(await screen.findByText(failure === 'key' ? 'Chave indisponível' : 'Não foi possível criptografar os dados do cartão.')).toBeInTheDocument();
      expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/payments/pay-appointments'))).toBe(false);
      return;
    }

    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/payments/pay-appointments'))).toBe(true));
    const paymentCall = fetchMock.mock.calls.find(([input]) => String(input).includes('/payments/pay-appointments'))!;
    const payload = JSON.parse(String(paymentCall[1]?.body));
    expect(encryptCard).toHaveBeenCalledWith(expect.objectContaining({ publicKey: 'card-key', number: '4111111111111111' }));
    expect(payload).toEqual(expect.objectContaining({ cc_id: 'new', cc_encrypted: 'ciphertext', cc_last_four: '1111' }));
    expect(payload).not.toHaveProperty('cc_number');
    expect(payload).not.toHaveProperty('cc_expiry');
    expect(payload).not.toHaveProperty('cc_secure_code');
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

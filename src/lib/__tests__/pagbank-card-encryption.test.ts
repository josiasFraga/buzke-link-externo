import { afterEach, describe, expect, it, vi } from 'vitest';
import { encryptPagBankCard } from '../pagbank-card-encryption';

const params = {
  publicKey: 'card-key',
  holder: 'Cliente',
  number: '4111 1111 1111 1111',
  expiry: '12/30',
  securityCode: '123',
};

afterEach(() => {
  delete window.PagSeguro;
  document.getElementById('pagbank-checkout-sdk')?.remove();
  vi.useRealTimers();
});

describe('encryptPagBankCard', () => {
  it('uses the official SDK and normalizes card data locally', async () => {
    const encryptCard = vi.fn().mockReturnValue({ encryptedCard: 'ciphertext', hasErrors: false });
    window.PagSeguro = { encryptCard };
    await expect(encryptPagBankCard(params)).resolves.toBe('ciphertext');
    expect(encryptCard).toHaveBeenCalledWith({
      publicKey: 'card-key', holder: 'Cliente', number: '4111111111111111',
      expMonth: '12', expYear: '2030', securityCode: '123',
    });
  });

  it('does not fall back to plaintext on SDK validation failure', async () => {
    window.PagSeguro = {
      encryptCard: vi.fn().mockReturnValue({ hasErrors: true, errors: [{ code: 'INVALID_NUMBER' }] }),
    };
    await expect(encryptPagBankCard(params)).rejects.toThrow('INVALID_NUMBER');
  });

  it('rejects an empty encrypted card returned by the SDK', async () => {
    window.PagSeguro = { encryptCard: vi.fn().mockReturnValue({ encryptedCard: '   ' }) };
    await expect(encryptPagBankCard(params)).rejects.toThrow('criptografar');
  });

  it('loads the SDK without including card data in the script URL or HTML', async () => {
    const promise = encryptPagBankCard(params);
    const script = document.getElementById('pagbank-checkout-sdk') as HTMLScriptElement;
    expect(script.src).toBe('https://assets.pagseguro.com.br/checkout-sdk-js/rc/dist/browser/pagseguro.min.js');
    expect(script.outerHTML).not.toContain('4111');
    window.PagSeguro = { encryptCard: vi.fn().mockReturnValue({ encryptedCard: 'ciphertext' }) };
    script.dispatchEvent(new Event('load'));
    await expect(promise).resolves.toBe('ciphertext');
  });

  it('removes a failed script and allows a new attempt', async () => {
    const first = encryptPagBankCard(params);
    const assertion = expect(first).rejects.toThrow('carregar');
    document.getElementById('pagbank-checkout-sdk')!.dispatchEvent(new Event('error'));
    await assertion;
    expect(document.getElementById('pagbank-checkout-sdk')).toBeNull();
    const retry = encryptPagBankCard(params);
    window.PagSeguro = { encryptCard: vi.fn().mockReturnValue({ encryptedCard: 'retry' }) };
    document.getElementById('pagbank-checkout-sdk')!.dispatchEvent(new Event('load'));
    await expect(retry).resolves.toBe('retry');
  });

  it('times out instead of leaving the checkout submitting indefinitely', async () => {
    vi.useFakeTimers();
    const promise = encryptPagBankCard(params);
    const assertion = expect(promise).rejects.toThrow('carregar');
    await vi.advanceTimersByTimeAsync(15000);
    await assertion;
    expect(document.getElementById('pagbank-checkout-sdk')).toBeNull();
  });

  it('rejects a loaded script without the SDK API', async () => {
    const promise = encryptPagBankCard(params);
    const assertion = expect(promise).rejects.toThrow('carregar');
    document.getElementById('pagbank-checkout-sdk')!.dispatchEvent(new Event('load'));
    await assertion;
  });
});

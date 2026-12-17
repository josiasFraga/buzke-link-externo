const PAGBANK_SDK_URL = 'https://assets.pagseguro.com.br/checkout-sdk-js/rc/dist/browser/pagseguro.min.js';
const PAGBANK_SDK_SCRIPT_ID = 'pagbank-checkout-sdk';

interface PagBankEncryptionResult {
  encryptedCard?: string;
  hasErrors?: boolean;
  errors?: Array<{ code?: string; message?: string }>;
}

declare global {
  interface Window {
    PagSeguro?: {
      encryptCard: (params: {
        publicKey: string;
        holder: string;
        number: string;
        expMonth: string;
        expYear: string;
        securityCode: string;
      }) => PagBankEncryptionResult;
    };
  }
}

async function loadPagBankSdk(): Promise<void> {
  if (window.PagSeguro?.encryptCard) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const existingScript = document.getElementById(PAGBANK_SDK_SCRIPT_ID) as HTMLScriptElement | null;
    const script = existingScript || document.createElement('script');
    const cleanup = () => {
      clearTimeout(timer);
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };
    const onError = () => {
      cleanup();
      script.remove();
      reject(new Error('Não foi possível carregar o SDK seguro do PagBank. Tente novamente.'));
    };
    const onLoad = () => {
      if (!window.PagSeguro?.encryptCard) {
        onError();
        return;
      }
      cleanup();
      resolve();
    };
    const timer = setTimeout(onError, 15000);
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    if (!existingScript) {
      script.id = PAGBANK_SDK_SCRIPT_ID;
      script.src = PAGBANK_SDK_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  if (!window.PagSeguro?.encryptCard) {
    throw new Error('SDK de criptografia do PagBank indisponível.');
  }
}

export async function encryptPagBankCard(params: {
  publicKey: string;
  holder: string;
  number: string;
  expiry: string;
  securityCode: string;
}): Promise<string> {
  await loadPagBankSdk();

  const [expMonth, expYear] = params.expiry.split('/');
  const result = window.PagSeguro!.encryptCard({
    publicKey: params.publicKey,
    holder: params.holder,
    number: params.number.replace(/\D/g, ''),
    expMonth,
    expYear: expYear?.length === 2 ? `20${expYear}` : expYear,
    securityCode: params.securityCode.replace(/\D/g, ''),
  });

  if (result.hasErrors || typeof result.encryptedCard !== 'string' || !result.encryptedCard.trim()) {
    const details = result.errors?.map((error) => error.message || error.code).filter(Boolean).join(', ');
    throw new Error(details || 'Não foi possível criptografar os dados do cartão.');
  }

  return result.encryptedCard;
}

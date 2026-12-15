import { describe, expect, it } from 'vitest';
import { getInternalLoginNext, getLoginLocale, loginContinuationPath } from './login-destination';

const origin = 'https://gambito.example';

describe('continuação do login', () => {
  it('preserva caminho, consulta e âncora do destino', () => {
    const next = '/en/torneios/teste?rodada=3#mesas';
    expect(getInternalLoginNext(next, origin)?.href).toBe(`${origin}${next}`);
    const continuation = new URL(loginContinuationPath({ next, locale: 'en' }), origin);
    expect(continuation.searchParams.get('next')).toBe(next);
    expect(getLoginLocale(continuation.searchParams.get('locale'))).toBe('en');
  });

  it.each([null, '//outro.example', '/\\outro.example', 'https://outro.example', '/auth/continuar', '/es/entrar'])(
    'ignora destino inválido ou circular: %s',
    (next) => expect(getInternalLoginNext(next, origin)).toBeUndefined(),
  );
});

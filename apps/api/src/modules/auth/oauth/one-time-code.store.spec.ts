import { ONE_TIME_CODE_TTL_SECONDS } from '@fio/shared';
import { OneTimeCodeStore } from './one-time-code.store.js';

describe('OneTimeCodeStore', () => {
  const now = 1_800_000_000_000;

  it('emite códigos opacos de alta entropía (no JWT)', () => {
    const code = new OneTimeCodeStore().issue('user-1', now);
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(code.split('.')).toHaveLength(1);
  });

  it('es de un solo uso', () => {
    const store = new OneTimeCodeStore();
    const code = store.issue('user-1', now);
    expect(store.consume(code, now + 1)).toBe('user-1');
    expect(store.consume(code, now + 2)).toBeNull();
  });

  it(`expira a los ${ONE_TIME_CODE_TTL_SECONDS}s y queda invalidado`, () => {
    const store = new OneTimeCodeStore();
    const code = store.issue('user-1', now);
    expect(store.consume(code, now + ONE_TIME_CODE_TTL_SECONDS * 1000)).toBeNull();
    expect(store.consume(code, now)).toBeNull();
  });

  it('rechaza códigos desconocidos', () => {
    expect(new OneTimeCodeStore().consume('nope', now)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { samePerson } from '../series/city-medals';

describe('mesmo atleta escrito de outro jeito nas etapas', () => {
  it('junta nome cortado de jeitos diferentes na mesma categoria', () => {
    const a = { name: 'Miguel Marciano Cangussu de Az Carvalho', section: 'U09 Masc' };
    expect(samePerson(a, { name: 'Miguel Marciano Cangussu de Azev', section: 'Sub-09 Masc' })).toBe(true);
    expect(samePerson(a, { name: 'Miguel Marciano Cangussu De Azevedo', section: 'SUB09MASC' })).toBe(true);
  });

  it('junta palavras em outra ordem', () => {
    expect(samePerson({ name: 'Queiroz Ana Carolline Graciano', section: 'U15' }, { name: 'Ana Carolline Graciano Queiroz', section: 'Sub-15 Fem' })).toBe(true);
  });

  it('não junta irmãos nem categoria diferente', () => {
    expect(samePerson({ name: 'Mariana Felix Vilela', section: 'Sub-11 Fem' }, { name: 'Vitor Gabriel Felix Vilela', section: 'Sub-11 Masc' })).toBe(false);
    expect(samePerson({ name: 'Miguel Marciano Cangussu', section: 'Sub-09 Masc' }, { name: 'Miguel Marciano Cangussu Filho', section: 'Sub-13 Masc' })).toBe(false);
  });
});

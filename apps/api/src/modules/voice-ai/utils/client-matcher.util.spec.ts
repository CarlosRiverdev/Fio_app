import { matchClients, normalizeName, scoreName, type MatchableClient } from './client-matcher.util.js';

const client = (id: string, name: string): MatchableClient => ({ id, name, phone: null, balance: '0.00' });

const MARIA = client('maria', 'Maria Lopez');
const JOSE = client('jose', 'José Pérez');
const NUNEZ = client('nunez', 'Ana Núñez');
const JUANA = client('juana', 'Juana Mamani');

describe('normalizeName', () => {
  it('quita tildes, ñ y mayúsculas', () => {
    expect(normalizeName('  JOSÉ  Pérez-Núñez ')).toBe('jose perez nunez');
  });
});

describe('matchClients', () => {
  const clients = [MARIA, JOSE, NUNEZ, JUANA];

  it('tildes y mayúsculas no afectan', () => {
    const res = matchClients('JOSE PEREZ', clients);
    expect(res.suggestedClientId).toBe('jose');
    expect(res.matchedClients[0]?.score).toBe(1);
    expect(matchClients('ana nunez', clients).suggestedClientId).toBe('nunez');
  });

  it('coincidencia parcial con tratamiento: "Doña María" -> "Maria Lopez"', () => {
    const res = matchClients('Doña María', clients);
    expect(res.suggestedClientId).toBe('maria');
    expect(res.isNewClientSuggested).toBe(false);
  });

  it('tolera errores de transcripción ("Maria Lopes")', () => {
    expect(matchClients('Maria Lopes', clients).suggestedClientId).toBe('maria');
  });

  it('cliente inexistente -> isNewClientSuggested', () => {
    const res = matchClients('Rosa Quispe', clients);
    expect(res.isNewClientSuggested).toBe(true);
    expect(res.suggestedClientId).toBeNull();
    expect(res.matchedClients).toEqual([]);
  });

  it('nombre parecido pero distinto ("Juan" vs "Juana") -> sugerencia débil, no autoselección', () => {
    const res = matchClients('Juan', clients);
    expect(res.suggestedClientId).toBeNull();
    expect(res.isNewClientSuggested).toBe(true);
    expect(res.matchedClients.map((c) => c.id)).toContain('juana');
  });

  it('ambigüedad (dos Marías) -> candidatos sin autoselección', () => {
    const res = matchClients('María', [MARIA, client('maria2', 'María Fernández')]);
    expect(res.suggestedClientId).toBeNull();
    expect(res.isNewClientSuggested).toBe(false);
    expect(res.matchedClients).toHaveLength(2);
  });

  it('devuelve como máximo 3 candidatos ordenados por score', () => {
    const many = ['Carlos Ruiz', 'Carla Ruiz', 'Carlos Rios', 'Carlo Ruiz'].map((n, i) => client(`c${i}`, n));
    const res = matchClients('Carlos Ruiz', many);
    expect(res.matchedClients).toHaveLength(3);
    expect(res.matchedClients[0]?.id).toBe('c0');
    const scores = res.matchedClients.map((c) => c.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('sin nombre -> sin matching', () => {
    expect(matchClients(null, clients)).toEqual({
      matchedClients: [],
      suggestedClientId: null,
      isNewClientSuggested: false,
    });
  });
});

describe('scoreName', () => {
  it('apellido extra dictado sigue siendo coincidencia fuerte', () => {
    expect(scoreName('María López García', 'Maria Lopez')).toBeGreaterThanOrEqual(0.85);
  });
  it('nombres compuestos pegados', () => {
    expect(scoreName('Mariajose', 'María José')).toBeGreaterThanOrEqual(0.85);
  });
});

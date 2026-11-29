import type { VoiceMatchedClient } from '@fio/shared';

/** Cliente activo del negocio ya proyectado (saldo como string exacto). */
export interface MatchableClient {
  id: string;
  name: string;
  phone: string | null;
  balance: string;
}

/** Lo que decide el matcher (puro); el servicio lo enriquece con datos del cliente. */
export type MatchedClientCore = Pick<VoiceMatchedClient, 'id' | 'name' | 'phone' | 'balance' | 'score'>;

export interface ClientMatchResult {
  matchedClients: MatchedClientCore[];
  suggestedClientId: string | null;
  isNewClientSuggested: boolean;
}

/** Score mínimo para aparecer como candidato. */
export const MATCH_MIN_SCORE = 0.6;
/** Score a partir del cual una coincidencia se considera fuerte. */
export const MATCH_STRONG_SCORE = 0.85;
/** Ventaja mínima del primero sobre el segundo para autoseleccionar. */
export const MATCH_AMBIGUITY_GAP = 0.1;
/** Similitud mínima para considerar que dos tokens "son el mismo". */
const TOKEN_MATCH_SIM = 0.8;
const MAX_CANDIDATES = 3;

/** Tratamientos y conectores que no identifican a la persona. */
const STOPWORDS = new Set([
  'don', 'dona', 'senor', 'senora', 'senorita', 'sr', 'sra', 'srta', 'seno', 'sen',
  'dr', 'dra', 'doctor', 'doctora', 'profe', 'profesor', 'profesora', 'lic',
  'tio', 'tia', 'vecino', 'vecina', 'compadre', 'comadre', 'casera', 'casero',
  'caserita', 'caserito', 'amigo', 'amiga', 'joven', 'mi', 'el', 'la', 'los', 'las',
  'de', 'del', 'y',
]);

/** Minúsculas, sin tildes/diéresis/ñ, sólo alfanuméricos y espacios simples. */
export function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(value: string): string[] {
  const all = normalizeName(value).split(' ').filter(Boolean);
  const meaningful = all.filter((t) => !STOPWORDS.has(t));
  // "El Tío" registrado tal cual: si todo son stopwords, se conservan.
  return meaningful.length > 0 ? meaningful : all;
}

/** Distancia de Levenshtein O(n·m) con dos filas. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = Array.from<number>({ length: b.length + 1 }).fill(0);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length]!;
}

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
}

/**
 * Score 0..1 entre el nombre dictado y un cliente:
 *  - Se emparejan los tokens del lado MÁS CORTO contra el más largo (permite
 *    "María" ~ "María López" y "María López García" ~ "María López").
 *  - 85% = similitud media de esos tokens; 15% = cobertura del lado largo
 *    (premia coincidencias completas sobre parciales).
 *  - También se compara la cadena compacta ("mariajose" ~ "maria jose").
 */
export function scoreName(spoken: string, clientName: string): number {
  const q = tokenize(spoken);
  const c = tokenize(clientName);
  if (q.length === 0 || c.length === 0) return 0;

  const [short, long] = q.length <= c.length ? [q, c] : [c, q];
  const used = new Set<number>();
  let simSum = 0;
  for (const s of short) {
    let best = 0;
    let bestIdx = -1;
    long.forEach((l, idx) => {
      if (used.has(idx)) return;
      const sim = similarity(s, l);
      if (sim > best) [best, bestIdx] = [sim, idx];
    });
    if (bestIdx >= 0 && best >= TOKEN_MATCH_SIM) used.add(bestIdx);
    simSum += best;
  }
  const tokenScore = 0.85 * (simSum / short.length) + 0.15 * (used.size / long.length);
  const compactScore = similarity(q.join(''), c.join(''));
  return Math.round(Math.max(tokenScore, compactScore) * 1000) / 1000;
}

/**
 * Matching difuso sobre los clientes ACTIVOS del negocio (el filtrado por
 * businessId/isActive lo hace la consulta; esta función es pura).
 */
export function matchClients(spokenName: string | null, clients: MatchableClient[]): ClientMatchResult {
  if (!spokenName || tokenize(spokenName).length === 0) {
    return { matchedClients: [], suggestedClientId: null, isNewClientSuggested: false };
  }

  const ranked = clients
    .map((client) => ({ client, score: scoreName(spokenName, client.name) }))
    .filter((r) => r.score >= MATCH_MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.client.name.localeCompare(b.client.name, 'es'));

  const matchedClients: MatchedClientCore[] = ranked.slice(0, MAX_CANDIDATES).map((r) => ({
    id: r.client.id,
    name: r.client.name,
    phone: r.client.phone,
    balance: r.client.balance,
    score: r.score,
  }));

  const [top, second] = ranked;
  const isClearWinner =
    top !== undefined &&
    top.score >= MATCH_STRONG_SCORE &&
    (second === undefined || top.score - second.score >= MATCH_AMBIGUITY_GAP);

  return {
    matchedClients,
    suggestedClientId: isClearWinner ? top.client.id : null,
    // Ninguna coincidencia fuerte => probablemente es un cliente nuevo
    // (los candidatos débiles se siguen mostrando como sugerencia).
    isNewClientSuggested: !ranked.some((r) => r.score >= MATCH_STRONG_SCORE),
  };
}

export type FieldErrors<K extends string = string> = Partial<Record<K, string>>

interface IssueLike {
  path: PropertyKey[]
  message: string
}

/** Primer mensaje por campo de un error de Zod (para mostrar junto a cada input). */
export function zodFieldErrors<K extends string>(error: { issues: IssueLike[] }): FieldErrors<K> {
  const out: FieldErrors<K> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '') as K
    if (key && !out[key]) out[key] = issue.message
  }
  return out
}

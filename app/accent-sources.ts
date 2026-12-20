/** Where 読み, 型 and OJAD answers come from (decisions 56, 87 and 91). Pure, for tests. */
export type Source = "laptop" | "service";

export function sourcesFor(who: { readonly owner: boolean } | null, laptop: boolean): Source[] {
  if (who === null) return laptop ? ["laptop"] : [];
  return who.owner && laptop ? ["service", "laptop"] : ["service"];
}

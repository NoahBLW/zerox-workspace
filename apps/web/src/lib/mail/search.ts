/** Prefix search over the stored metadata: "quart pla" finds "Quarterly plan". */
export function searchQuery(input: string): string | null {
  const tokens = input
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
  return tokens.length ? tokens.map((token) => `${token}:*`).join(" & ") : null;
}

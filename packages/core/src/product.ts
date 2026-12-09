/**
 * The product's identity, in one place.
 *
 * "ZeroX Workspace" is a working title. Renaming the product means changing
 * this file, the repository name and the docs — nothing else. Internal
 * packages deliberately use the neutral `@repo/*` scope, and persisted keys
 * use `storagePrefix`, which must stay stable across renames so people keep
 * their local settings.
 */
export const product = {
  name: "ZeroX Workspace",
  shortName: "ZeroX",
  slug: "zerox-workspace",
  license: "MIT",
  storagePrefix: "zx",
  repository: {
    url: "https://github.com/NoahBLW/zerox-workspace",
    /** The repository is private until GitHub can serve it publicly; links stay hidden until then. */
    isPublic: false,
  },
} as const;

export type Product = typeof product;

/** Namespaced key for browser storage, e.g. `zx:theme`. */
export function storageKey(name: string): string {
  return `${product.storagePrefix}:${name}`;
}

import { getLocale, type Locale } from "./locale";

type Tree = { readonly [key: string]: unknown };

function isTree(value: unknown): value is Tree {
  return typeof value === "object" && value !== null;
}

function lookup(catalogs: Record<Locale, Tree>, path: readonly string[]): unknown {
  let node: unknown = catalogs[getLocale()];
  for (const key of path) {
    if (!isTree(node)) return undefined;
    node = node[key];
  }
  return node;
}

function view(catalogs: Record<Locale, Tree>, shape: Tree, path: readonly string[]): Tree {
  return new Proxy(shape, {
    get(_target, key) {
      if (typeof key !== "string") return undefined;
      const next = [...path, key];
      const value = lookup(catalogs, next);
      const sibling = shape[key];
      return isTree(value) && isTree(sibling) ? view(catalogs, sibling, next) : value;
    },
  });
}

function hasShape<T extends Tree>(value: Tree, shape: T): value is T {
  return Object.keys(shape).every((key) => key in value);
}

export function createCopy<T extends Tree>(catalogs: Record<Locale, T>): T {
  const proxy = view(catalogs, catalogs.en, []);
  if (!hasShape(proxy, catalogs.en)) throw new Error("The copy proxy lost the shape of the English catalog.");
  return proxy;
}

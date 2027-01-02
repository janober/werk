/**
 * Addresses as a table: each route pairs a pattern with the place it stands for, in both directions. A pattern names
 * the parts that vary: `/workspace/:id?show` has an `id`, and a `show` that may be missing.
 */

type PathNames<P extends string> = P extends `${string}:${infer Rest}`
  ? Rest extends `${infer Name}/${infer More}`
    ? Name | PathNames<More>
    : Rest
  : never;

type QueryNames<Q extends string> = Q extends `${infer Name}&${infer More}`
  ? Name | QueryNames<More>
  : Q;

/** What fills a pattern in: a string for each part of its path, and maybe one for each name after the `?`. */
type Params<P extends string> = P extends `${infer Path}?${infer Query}`
  ? Record<PathNames<Path>, string> & Partial<Record<QueryNames<Query>, string>>
  : Record<PathNames<P>, string>;

type Values = Record<string, string | undefined>;

interface Page<P extends string, Place, From> {
  /**
   * What fills the address in for a place of this route, or null for any other place. Left out when the address is only
   * read: a shorter form, or an old one that has to go on working.
   */
  write?: (place: Place) => Params<P> | null;
  /** The place an address leads to, or null when there's none after all. */
  read: (params: Params<P>, from: From) => Place | null;
}

interface Route<Place, From> {
  write: (place: Place) => string | null;
  read: (path: string[], query: URLSearchParams, from: From) => Place | null;
}

/** Colons are fine in an address, and ids with a kind in front read better with them. */
const encode = (part: string) =>
  encodeURIComponent(part).replaceAll('%3A', ':');

/** Makes a route for tables of these places. In two steps, so the names in a pattern are checked where it's used. */
export const routeFor =
  <Place, From>() =>
  <P extends string>(
    pattern: P,
    {write, read}: Page<P, Place, From>,
  ): Route<Place, From> => {
    const [path = '', query = ''] = pattern.split('?');
    const parts = path.split('/').filter(Boolean);
    const names = query.split('&').filter(Boolean);

    return {
      write(place) {
        const values: Values | null = write?.(place) ?? null;
        if (!values) return null;

        const filled = parts.map(part =>
          part.startsWith(':') ? encode(values[part.slice(1)] ?? '') : part,
        );

        const search = names.flatMap(name => {
          const value = values[name];

          return value ? [`${name}=${encode(value)}`] : [];
        });

        return `/${filled.join('/')}${search.length ? `?${search.join('&')}` : ''}`;
      },

      read(given, search, from) {
        if (given.length !== parts.length) return null;
        const values: Values = {};

        for (const [i, part] of parts.entries()) {
          if (part.startsWith(':')) values[part.slice(1)] = given[i];
          else if (part !== given[i]) return null;
        }

        for (const name of names) values[name] = search.get(name) || undefined;

        return read(values as Params<P>, from);
      },
    };
  };

export interface RouteTable<Place, From> {
  /** The address of a place, or null when no route is for it. */
  addressOf: (place: Place) => string | null;
  /** The place at an address, or null when no route leads anywhere from it. */
  placeAt: (address: string, from: From) => Place | null;
}

/** The routes together. The first that fits wins, so `/bots/new` goes before `/bots/:id`. */
export function routeTable<Place, From>(
  routes: readonly Route<Place, From>[],
): RouteTable<Place, From> {
  const first = <T>(of: (route: Route<Place, From>) => T | null): T | null => {
    for (const route of routes) {
      const found = of(route);
      if (found !== null) return found;
    }

    return null;
  };

  return {
    addressOf: place => first(route => route.write(place)),

    placeAt(address, from) {
      const [path = '', search = ''] = address.split('?');
      let parts: string[];

      try {
        parts = path.split('/').filter(Boolean).map(decodeURIComponent);
      } catch {
        return null;
      }

      const query = new URLSearchParams(search);

      return first(route => route.read(parts, query, from));
    },
  };
}

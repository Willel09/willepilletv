// Providers' categories are a mess ("SE | ACTION 4K", "EN - Action & Adventure", "Komedi HD"): the same genre many times over, with
// country and quality tags. This reads the genre out of a category name, or out of a title's own genre text ("Action, Sci-Fi / Aventura"),
// so films and series can be browsed by genre as well as by the provider's categories.

/** Genre name -> words that mean it (accents and case are folded before matching; English, Swedish and the common European ones) */
const GENRES: [string, RegExp][] = [
  ['Action', /\b(action|actie|aktion|accion|azione|akcja)\b/],
  ['Adventure', /\b(adventure|aventure|aventura|abenteuer|aventyr|avventura)\b/],
  ['Animation', /\b(animation|animated|animerad|animacion|zeichentrick|cartoons?|anime)\b/],
  ['Comedy', /\b(comedy|comedies|comedie|comedia|komedi|komodie|commedia)\b/],
  ['Crime', /\b(crime|krim|kriminal|policier|krimi)\b/],
  ['Documentary', /\b(documentary|documentaries|documentaire|documental|dokumentar|dokumentarfilm|docu|dokumentarer)\b/],
  ['Drama', /\b(drama|dramas|dramat)\b/],
  ['Family', /\b(family|familj|familie|famille|familia|famiglia)\b/],
  ['Kids', /\b(kids?|children|childrens|barn|barnfilm|enfants|ninos|kinder)\b/],
  ['Fantasy', /\b(fantasy|fantasi|fantastique|fantastico)\b/],
  ['History', /\b(history|historical|historia|historie|histoire|historisch|storia)\b/],
  ['Horror', /\b(horror|skrack|terror|horreur|schock)\b/],
  ['Music', /\b(music|musical|musik|musique|musica|concert|konsert)\b/],
  ['Mystery', /\b(mystery|mysterium|misterio|mystere|geheimnis)\b/],
  ['Romance', /\b(romance|romantic|romantik|romantisk|romantique|romantico|liebe)\b/],
  ['Sci-Fi', /\b(sci ?fi|science fiction|scifi|sf|vetenskap)\b/],
  ['Thriller', /\b(thriller|thrillers|suspense|spannung)\b/],
  ['War', /\b(war|krig|guerre|guerra|krieg)\b/],
  ['Western', /\b(western|westerns)\b/],
  ['Sport', /\b(sport|sports|sporting)\b/],
  ['Biography', /\b(biography|biographical|biografi|biographie|biopic)\b/],
  ['Reality', /\b(reality|realityserier)\b/]
]

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')

/** The genres a piece of text names (a category name or a genre field), in the order of the list above */
export function genresIn(text: string): string[] {
  const t = fold(text)
  return GENRES.filter(([, re]) => re.test(t)).map(([g]) => g)
}

/** A title's own genre text, cleaned: "action, sci-fi / aventura" -> ["Action", "Adventure", "Sci-Fi"] (what is not a known genre is dropped) */
export const cleanGenres = (text: string | undefined): string[] => (text ? [...new Set(text.split(/[,/|;]+/).flatMap(genresIn))] : [])

/**
 * Titles by genre, from the provider's categories: a category counts for every genre its name mentions ("Action & Adventure" is both).
 * A merged title that sits in several categories of one genre is listed once. Biggest genre first; categories without a genre in
 * their name stay in the provider list only.
 */
export function buildGenres<T extends { groups?: unknown[] }>(groups: { name: string; items: T[] }[]): { genre: string; items: T[] }[] {
  const by = new Map<string, { groups: { name: string; items: T[] }[] }>()
  for (const g of groups)
    for (const genre of genresIn(g.name)) {
      const e = by.get(genre)
      if (e) e.groups.push(g)
      else by.set(genre, { groups: [g] })
    }
  const out: { genre: string; items: T[] }[] = []
  for (const [genre, { groups: gs }] of by) {
    const items: T[] = []
    // only merged titles can be in more than one category: only they need remembering
    const merged = new Set<T>()
    for (const g of gs)
      for (const it of g.items) {
        if (it.groups) {
          if (merged.has(it)) continue
          merged.add(it)
        }
        items.push(it)
      }
    out.push({ genre, items })
  }
  return out.sort((a, b) => b.items.length - a.items.length)
}

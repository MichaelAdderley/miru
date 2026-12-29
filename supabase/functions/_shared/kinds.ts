/** What an item is, going by its name. The person can correct it, so a guess is enough. */
export type Kind = 'shirt' | 'pants' | 'jacket' | 'shoes' | 'other';
export type Length = 'full' | 'cropped';
/** The standard shoes in experiments/phase0/shoe_shapes.py. */
export const STYLES = ['sneaker', 'hightop', 'laceup', 'loafer', 'flat', 'heel', 'boot', 'tallboot', 'slide', 'sandal'] as const;
export type Style = (typeof STYLES)[number];

const WORDS: [Kind, RegExp][] = [
  ['shirt', /\b(t-?shirts?|tees?|shirts?|tops?|tanks?|polos?|blouses?|henleys?)\b/g],
  ['pants', /\b(pants?|jeans?|trousers?|chinos?|joggers?|leggings?|tights|slacks|sweatpants|track ?pants|flares|culottes?|capris?|pull-ons)\b/g],
  ['jacket', /\b(jackets?|(?!waist|tail)\w*coats?|blazers?|parkas?|windbreakers?|bombers?|anoraks?|blousons?|shackets?|overshirts?|trench|puffers?)\b/g],
  ['shoes', /\b(shoes?|sneakers?|\w*boots?|booties|sandals?|loafers?|trainers|heels?|flats?|creepers?|pumps?|stilettos?|slingbacks?|mules?|slides?|slippers?|clogs?|flip[- ]?flops?|thongs|oxfords?|derb(y|ys|ies)|brogues?|monk ?straps?|moccasins?|espadrilles?|chukkas?|high[- ]?tops?|low[- ]?tops?|slip[- ]?ons?|mary ?-?janes?|ballerinas?|cleats)\b/g],
  ['other', /\b(shorts|\w*skirts?|skorts?|dress|dresses|jumpsuits?|rompers?|overalls|unitards?|leotards?|bodysuits?|hoodies?|sweatshirts?|sweaters?|cardigans?|bras?|socks?|hats?|caps?|bags?|robes?|waistcoats?|tailcoats?|vests?|gilets?|kimonos?|ponchos?|capes?|tuxedos?|suits?|sets?|covers?)\b/g],
];

/** English names end with the thing itself: "dress pants" are pants and a "denim jacket" is a jacket. */
function named(text: string): Kind | null {
  const name = text.toLowerCase().split(/ with | in |,/)[0];
  let last = -1;
  let found: Kind | null = null;
  for (const [kind, words] of WORDS) {
    for (const match of name.matchAll(words)) {
      const end = match.index + match[0].length;
      if (end >= last) [last, found] = [end, kind];
    }
  }
  // A jacket needs sleeves to be put on.
  return found === 'jacket' && /\bsleeveless\b/.test(name) ? 'other' : found;
}

// The first match wins, so the most particular words come first.
const SHOES: [Style, RegExp][] = [
  ['tallboot', /knee|tall|riding|mid-calf|cowboy|western boot|buckaroo|stretch-shaft|rain boot|wellington/],
  ['heel', /\bpumps?\b|stiletto|kitten|slingback heel|high.?heel|heeled (mule|sandal)|pointed slingback/],
  ['hightop', /high.?top|skate high|basketball|boxing|wrestling/],
  ['boot', /boot|chukka|jodhpur|packer/],
  ['slide', /slide|flip.?flop|thong|toe.?post|\bmules?\b|slipper|clog|footbed/],
  ['sandal', /sandal|cage|toe-loop/],
  ['loafer', /loafer|moccasin|driving|slip.?on|espadrille|boat|belgian|opera/],
  ['flat', /\bflats?\b|ballet|ballerina|mary.?jane|slingback|t-bar/],
  ['laceup', /oxford|derb|monk|brogue|wingtip|creeper|lace-up shoe|school/],
  ['heel', /\bheels?\b/],
];
const styled = (text: string): Style => SHOES.find(([, words]) => words.test(text.toLowerCase()))?.[0] ?? 'sneaker';

/** kind is null when the name gives nothing away. */
export function guess(title: string, type: string): { kind: Kind | null; length: Length; style: Style } {
  return { kind: named(type) ?? named(title), length: /\b(crop|cropped|capris?|culottes?|gauchos?)\b/i.test(`${type} ${title}`) ? 'cropped' : 'full', style: styled(`${type} ${title}`) };
}

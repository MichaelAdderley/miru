/** From the "Claude" page of the Miru file in Figma. */
export const colors = {
  /** Every screen is one of these cards, on a black base. */
  card: '#C8C8C8',
  /** A picture's own frame on the card. */
  frame: '#BCBCBC',
  line: '#B6B6B6',
  ink: '#000000',
  /** Labels and hints on the card. */
  soft: '#4A4A4A',
  white: '#FFFFFF',
  /** Labels and hints on black. */
  dim: 'rgba(255,255,255,0.72)',
  glass: 'rgba(255,255,255,0.18)',
  glassEdge: 'rgba(255,255,255,0.75)',
  tag: 'rgba(0,0,0,0.6)',
  error: '#8E1212',
  errorOnBlack: '#FF7A70',
} as const;

export const displayFont = 'TiltWarp_400Regular';
/** Comes with every iPhone. */
export const wordmarkFont = 'American Typewriter';
export const margin = 16;
/** The card's bottom corners. */
export const corner = 26;
/** The black strip under a card, with the tabs or a screen's buttons. */
export const DOCK = 80;

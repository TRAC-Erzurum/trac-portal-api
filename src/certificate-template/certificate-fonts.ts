import { join } from 'path';

export const CERTIFICATE_FONT_KEYS = [
  'noto-sans',
  'noto-serif',
  'montserrat',
  'merriweather',
  'playfair-display',
  'great-vibes',
  'dancing-script',
] as const;

export type CertificateFontKey = (typeof CERTIFICATE_FONT_KEYS)[number];

export const DEFAULT_CERTIFICATE_FONT: CertificateFontKey = 'noto-sans';

/**
 * Static TTFs only (not variable); variable fonts break pdf-lib glyph layout for Turkish.
 * Great Vibes has no bold face.
 */
export const CERTIFICATE_FONT_FILES: Record<
  CertificateFontKey,
  { regular: string; bold?: string }
> = {
  'noto-sans': {
    regular: 'NotoSans-Regular.ttf',
    bold: 'NotoSans-Bold.ttf',
  },
  'noto-serif': {
    regular: 'NotoSerif-Regular.ttf',
    bold: 'NotoSerif-Bold.ttf',
  },
  montserrat: {
    regular: 'Montserrat-Regular.ttf',
    bold: 'Montserrat-Bold.ttf',
  },
  merriweather: {
    regular: 'Merriweather-Regular.ttf',
    bold: 'Merriweather-Bold.ttf',
  },
  'playfair-display': {
    regular: 'PlayfairDisplay-Regular.ttf',
    bold: 'PlayfairDisplay-Bold.ttf',
  },
  'great-vibes': { regular: 'GreatVibes-Regular.ttf' },
  'dancing-script': {
    regular: 'DancingScript-Regular.ttf',
    bold: 'DancingScript-Bold.ttf',
  },
};

export function getCertificateFontFile(
  fontFamily?: CertificateFontKey,
  bold?: boolean,
): string {
  const files =
    CERTIFICATE_FONT_FILES[fontFamily ?? DEFAULT_CERTIFICATE_FONT] ??
    CERTIFICATE_FONT_FILES[DEFAULT_CERTIFICATE_FONT];
  return (bold && files.bold) || files.regular;
}

export function getCertificateFontsDir(): string {
  return join(__dirname, '..', 'assets', 'fonts');
}

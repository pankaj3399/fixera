// EU Countries with their dial codes
export interface Country {
  code: string; // ISO 3166-1 alpha-2
  name: string;
  dialCode: string;
  flag: string; // Emoji flag
}

export const EU_COUNTRIES: Country[] = [
  { code: 'AT', name: 'Austria', dialCode: '+43', flag: '🇦🇹' },
  { code: 'BE', name: 'Belgium', dialCode: '+32', flag: '🇧🇪' },
  { code: 'BG', name: 'Bulgaria', dialCode: '+359', flag: '🇧🇬' },
  { code: 'HR', name: 'Croatia', dialCode: '+385', flag: '🇭🇷' },
  { code: 'CY', name: 'Cyprus', dialCode: '+357', flag: '🇨🇾' },
  { code: 'CZ', name: 'Czech Republic', dialCode: '+420', flag: '🇨🇿' },
  { code: 'DK', name: 'Denmark', dialCode: '+45', flag: '🇩🇰' },
  { code: 'EE', name: 'Estonia', dialCode: '+372', flag: '🇪🇪' },
  { code: 'FI', name: 'Finland', dialCode: '+358', flag: '🇫🇮' },
  { code: 'FR', name: 'France', dialCode: '+33', flag: '🇫🇷' },
  { code: 'DE', name: 'Germany', dialCode: '+49', flag: '🇩🇪' },
  { code: 'GR', name: 'Greece', dialCode: '+30', flag: '🇬🇷' },
  { code: 'HU', name: 'Hungary', dialCode: '+36', flag: '🇭🇺' },
  { code: 'IE', name: 'Ireland', dialCode: '+353', flag: '🇮🇪' },
  { code: 'IT', name: 'Italy', dialCode: '+39', flag: '🇮🇹' },
  { code: 'LV', name: 'Latvia', dialCode: '+371', flag: '🇱🇻' },
  { code: 'LT', name: 'Lithuania', dialCode: '+370', flag: '🇱🇹' },
  { code: 'LU', name: 'Luxembourg', dialCode: '+352', flag: '🇱🇺' },
  { code: 'MT', name: 'Malta', dialCode: '+356', flag: '🇲🇹' },
  { code: 'NL', name: 'Netherlands', dialCode: '+31', flag: '🇳🇱' },
  { code: 'PL', name: 'Poland', dialCode: '+48', flag: '🇵🇱' },
  { code: 'PT', name: 'Portugal', dialCode: '+351', flag: '🇵🇹' },
  { code: 'RO', name: 'Romania', dialCode: '+40', flag: '🇷🇴' },
  { code: 'SK', name: 'Slovakia', dialCode: '+421', flag: '🇸🇰' },
  { code: 'SI', name: 'Slovenia', dialCode: '+386', flag: '🇸🇮' },
  { code: 'ES', name: 'Spain', dialCode: '+34', flag: '🇪🇸' },
  { code: 'SE', name: 'Sweden', dialCode: '+46', flag: '🇸🇪' },
];

// Get country by dial code
export function getCountryByDialCode(dialCode: string): Country | undefined {
  return EU_COUNTRIES.find(c => c.dialCode === dialCode);
}

// Get country by code
export function getCountryByCode(code: string): Country | undefined {
  return EU_COUNTRIES.find(c => c.code === code);
}

/** Lower-case, accent-free form so "België", "Belgie" and "BELGIË" compare equal. */
const foldCountryName = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const NAME_LOCALES = ['en', 'nl', 'fr', 'de'];
let countriesByFoldedName: Map<string, Country> | null = null;

/**
 * Finds a country by ISO code or by its name in any site language. Google
 * Places and older free-text profiles hold localized names such as "België".
 */
export function findCountry(value: string | null | undefined): Country | undefined {
  const folded = foldCountryName(value ?? '');
  if (!folded) return undefined;
  if (!countriesByFoldedName) {
    countriesByFoldedName = new Map();
    for (const country of EU_COUNTRIES) {
      countriesByFoldedName.set(foldCountryName(country.code), country);
      countriesByFoldedName.set(foldCountryName(country.name), country);
      for (const locale of NAME_LOCALES) {
        const name = new Intl.DisplayNames([locale], { type: 'region' }).of(country.code);
        if (name) countriesByFoldedName.set(foldCountryName(name), country);
      }
    }
  }
  return countriesByFoldedName.get(folded);
}

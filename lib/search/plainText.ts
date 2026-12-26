/** Letters Unicode does not split into letter and accent, and curly apostrophes. */
const PLAIN_LETTERS: Record<string, string> = { "’": "'", "‘": "'", ł: "l", ø: "o", đ: "d", ı: "i", œ: "oe", æ: "ae", ß: "ss", ð: "d", þ: "th" };

/** Lower case without accents: "helene" finds "Hélène", "lukasz" finds "Łukasz". */
export const plainText = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘łøđıœæßðþ]/g, (letter) => PLAIN_LETTERS[letter]);

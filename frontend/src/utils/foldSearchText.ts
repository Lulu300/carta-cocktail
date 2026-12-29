/** Literal filters ignore accents on letters, never standalone signs such as ^ or a lone mark. */
export function foldSearchText(value: string): string {
  return (
    value
      .normalize('NFD')
      // Diacritic alone also matches spacing characters. Only strip combining diacritics after a letter.
      .replace(/(\p{Letter})(?:(?=\p{Mark})\p{Diacritic})+/gu, '$1')
      .toLowerCase()
  );
}

export function isValidGlassCount(text: string, maximum: number): boolean {
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= maximum;
}

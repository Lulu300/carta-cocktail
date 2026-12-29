import { caseInsensitiveKey, tidyName } from '../../../utils/invisibleCharacters';

/** Repeated lines for one bottle are one name. Only distinct ids need a visible marker. */
export function eveningNames(entries: Map<number, string>) {
  const key = (name: string) => caseInsensitiveKey(tidyName(name));
  const counts = new Map<string, number>();
  for (const name of entries.values()) {
    const normalized = key(name);
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }
  const labels = new Map<number, string>();
  for (const [id, name] of entries) {
    labels.set(id, counts.get(key(name)) === 1 ? name : `${name} #${id}`);
  }
  return labels;
}

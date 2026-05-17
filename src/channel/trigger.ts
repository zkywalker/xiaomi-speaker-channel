import type { TriggerMatch } from "./events.ts";

export interface TriggerResult {
  match: TriggerMatch;
  normalizedText: string;
}

export function normalizeInputText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function matchTrigger(text: string, prefixes: string[]): TriggerResult {
  const normalized = normalizeInputText(text);
  for (const prefix of prefixes) {
    const cleanPrefix = normalizeInputText(prefix);
    if (!cleanPrefix) {
      continue;
    }
    if (normalized === cleanPrefix) {
      return {
        match: { matched: true, prefix: cleanPrefix, mode: "explicit_prefix" },
        normalizedText: "",
      };
    }
    if (normalized.startsWith(cleanPrefix)) {
      const remainder = normalized.slice(cleanPrefix.length).replace(/^[\s，,：:]+/, "").trim();
      return {
        match: { matched: true, prefix: cleanPrefix, mode: "explicit_prefix" },
        normalizedText: remainder,
      };
    }
  }

  return {
    match: { matched: false, mode: "none" },
    normalizedText: normalized,
  };
}


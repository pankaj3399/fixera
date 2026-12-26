import { useCallback, useState } from "react";
import {
  mergeContentTranslations,
  translateContentText,
  type ContentTextTranslator,
  type ContentTranslations,
} from "@/lib/contentTranslations";

/**
 * `ct(text)` for responses a component fetches itself (the service
 * configuration in the project wizard): pass each response's
 * `contentTranslations` to `addTranslations`. Show `ct(value)`, keep saving
 * `value`.
 */
export function useFetchedContentText(): {
  ct: ContentTextTranslator;
  addTranslations: (translations: ContentTranslations | null | undefined) => void;
} {
  const [translations, setTranslations] = useState<ContentTranslations | undefined>(undefined);
  const addTranslations = useCallback((next: ContentTranslations | null | undefined) => {
    if (next) setTranslations((previous) => mergeContentTranslations(previous, next));
  }, []);
  const ct = useCallback(
    <T extends string | null | undefined>(value: T) => translateContentText(translations, value),
    [translations]
  ) as ContentTextTranslator;
  return { ct, addTranslations };
}

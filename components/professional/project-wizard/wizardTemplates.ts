import { useCallback } from "react";
import { useTranslations } from "next-intl";
import enWizardSteps from "@/messages/en/projectWizardSteps.json";

type TemplateKey = keyof typeof enWizardSteps.templates;

const TEMPLATE_KEY_BY_ENGLISH_TEXT = new Map<string, TemplateKey>(
  (Object.keys(enWizardSteps.templates) as TemplateKey[]).map((key) => [enWizardSteps.templates[key], key])
);

/**
 * Shows the wizard's own suggestions (extra options, conditions, RFQ and
 * post-booking questions with their answers) in the page language. The English
 * text stays the value that is saved, so projects do not depend on the
 * language they were written in. Any other text is returned as written.
 */
export function useWizardTemplateText(): (text: string) => string {
  const t = useTranslations("projectWizardSteps");
  return useCallback(
    (text: string) => {
      const key = TEMPLATE_KEY_BY_ENGLISH_TEXT.get(text);
      return key ? t(`templates.${key}`) : text;
    },
    [t]
  );
}

import { Shield } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import RichTextRenderer from "@/components/cms/RichTextRenderer";
import MachineTranslatedNote from "@/components/cms/MachineTranslatedNote";
import { publicGetCms } from "@/lib/cms/public";
import { buildMetadata, servedContentLocale } from "@/lib/seo/metadata";
import JsonLd from "@/components/seo/JsonLd";
import { breadcrumbSchema } from "@/lib/seo/jsonLd";
import { routeContext, type RouteContextParams } from "@/lib/server/routeContext";

export const dynamic = "force-dynamic";

async function fetchPrivacyContent() {
  return publicGetCms("policy", "privacy-policy");
}

export async function generateMetadata({ params }: { params: RouteContextParams }): Promise<Metadata> {
  await routeContext(params);
  const [content, t] = await Promise.all([
    fetchPrivacyContent(),
    getTranslations("content"),
  ]);
  return buildMetadata({
    title: content?.seo?.titleTag || content?.title || t("privacyPolicy.metaTitle"),
    description:
      content?.seo?.metaDescription ||
      content?.excerpt ||
      t("privacyPolicy.metaDescription"),
    path: content?.seo?.canonical || "/privacy-policy",
    noindex: content?.seo?.noindex,
    locale: servedContentLocale(content?.locale),
  });
}

export default async function PrivacyPolicyPage({ params }: { params: RouteContextParams }) {
  await routeContext(params);
  const [content, t] = await Promise.all([
    fetchPrivacyContent(),
    getTranslations("content"),
  ]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-rose-50 via-pink-50 to-white pb-20">
      <JsonLd
        data={breadcrumbSchema([
          { name: t("breadcrumbs.home"), path: "/" },
          { name: t("breadcrumbs.privacyPolicy"), path: "/privacy-policy" },
        ])}
      />
      <div className="mx-auto max-w-4xl px-6 pt-24">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-rose-200 via-pink-200 to-orange-200 p-[1.5px] shadow-md shadow-rose-100">
          <div className="relative rounded-[calc(1.5rem-1.5px)] bg-gradient-to-br from-white via-rose-50/50 to-pink-50/50 px-8 py-12 text-center">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-rose-400 to-pink-500 text-white shadow-lg shadow-rose-200">
              <Shield size={22} />
            </div>
            <h1 className="bg-gradient-to-r from-rose-600 via-pink-500 to-orange-500 bg-clip-text pb-[0.2em] text-4xl font-bold text-transparent md:text-5xl">
              {content?.title || t("privacyPolicy.metaTitle")}
            </h1>
            {content?.excerpt && (
              <p className="mt-3 text-rose-600/80">{content.excerpt}</p>
            )}
          </div>
        </div>

        <div className="mt-10 rounded-3xl bg-gradient-to-br from-rose-200 via-pink-200 to-orange-200 p-[1.5px] shadow-md shadow-rose-100">
          <div className="rounded-[calc(1.5rem-1.5px)] bg-white px-8 py-10">
            {content?.body ? (
              <>
                <MachineTranslatedNote
                  autoTranslated={content.autoTranslated}
                  label={t("machineTranslatedNote")}
                  className="mb-4"
                />
                <RichTextRenderer html={content.body} lang={servedContentLocale(content.locale)} />
              </>
            ) : (
              <div className="py-10 text-center">
                <h2 className="text-xl font-semibold text-rose-900">{t("privacyPolicy.comingSoonTitle")}</h2>
                <p className="mt-2 text-sm text-rose-500">{t("privacyPolicy.comingSoonDescription")}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

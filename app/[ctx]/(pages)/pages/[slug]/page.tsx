import Image from "next/image";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { publicGetCms, shortenCmsUnavailableCache } from "@/lib/cms/public";
import CmsUnavailable from "@/components/cms/CmsUnavailable";
import type { CmsContent } from "@/lib/cms";
import { cmsCoverAlt } from "@/lib/cms";
import RichTextRenderer from "@/components/cms/RichTextRenderer";
import MachineTranslatedNote from "@/components/cms/MachineTranslatedNote";
import { buildMetadata, servedContentLocale } from "@/lib/seo/metadata";
import JsonLd from "@/components/seo/JsonLd";
import { breadcrumbSchema } from "@/lib/seo/jsonLd";
import { routeContext } from "@/lib/server/routeContext";
import { isProfessionalOnlyPageSlug } from "@/lib/auth/routeAccess";
import { ProfessionalOnlyContent } from "@/components/auth/ProfessionalOnly";

export const revalidate = 21600;

/** Rendered on the first visit of each page, then cached (ISR). */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

const RESERVED_SLUGS = new Set(["about", "privacy-policy"]);

/** Landing page, else policy page; "unavailable" when the CMS could not be reached (CA4). */
async function loadCmsPage(slug: string): Promise<CmsContent | null | "unavailable"> {
  try {
    return (await publicGetCms("landing", slug)) || (await publicGetCms("policy", slug));
  } catch {
    return "unavailable";
  }
}

interface Props {
  params: Promise<{ ctx: string; slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await routeContext(params);
  const { slug } = await params;
  const t = await getTranslations("content");
  if (RESERVED_SLUGS.has(slug)) return buildMetadata({ title: t("cmsPage.notFoundTitle"), path: `/pages/${slug}`, noindex: true });
  const loaded = await loadCmsPage(slug);
  if (loaded === "unavailable") return buildMetadata({ title: t("unavailable.title"), path: `/pages/${slug}`, noindex: true });
  const content = loaded;
  if (!content) return buildMetadata({ title: t("cmsPage.notFoundTitle"), path: `/pages/${slug}`, noindex: true });
  return buildMetadata({
    title: content.seo?.titleTag || content.title,
    description: content.seo?.metaDescription || content.excerpt,
    path: content.seo?.canonical || `/pages/${content.slug}`,
    image: content.seo?.ogImage || content.coverImage,
    noindex: content.seo?.noindex || isProfessionalOnlyPageSlug(slug),
    locale: servedContentLocale(content.locale),
  });
}

export default async function GenericCmsPage({ params }: Props) {
  await routeContext(params);
  const { slug } = await params;
  const t = await getTranslations("content");
  if (RESERVED_SLUGS.has(slug)) notFound();
  const content = await loadCmsPage(slug);
  if (content === "unavailable") {
    await shortenCmsUnavailableCache();
    return <CmsUnavailable retryHref={`/pages/${encodeURIComponent(slug)}`} backHref="/" backLabel={t("breadcrumbs.home")} />;
  }
  if (!content) notFound();

  const page = (
    <div className="min-h-screen bg-gradient-to-br from-rose-50 via-pink-50 to-white pt-24 pb-20">
      <JsonLd
        data={breadcrumbSchema([
          { name: t("breadcrumbs.home"), path: "/" },
          { name: content.title, path: `/pages/${content.slug}` },
        ])}
      />
      {content.coverImage && (
        <div className="mx-auto max-w-5xl px-6">
          <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-rose-200 via-pink-200 to-orange-200 p-[1.5px] shadow-xl shadow-rose-100">
            <Image
              src={content.coverImage}
              alt={cmsCoverAlt(content)}
              width={1280}
              height={560}
              sizes="(min-width: 1280px) 1024px, calc(100vw - 3rem)"
              className="aspect-[16/7] w-full rounded-[calc(1.5rem-1.5px)] object-cover"
            />
          </div>
        </div>
      )}
      <div className="mx-auto mt-10 max-w-3xl px-6">
        <h1 className="bg-gradient-to-r from-rose-700 via-pink-600 to-rose-500 bg-clip-text pb-[0.2em] text-4xl font-bold text-transparent md:text-5xl">
          {content.title}
        </h1>
        {content.excerpt && <p className="mt-4 text-lg text-rose-600/80">{content.excerpt}</p>}
        <div className="mt-8">
          <MachineTranslatedNote
            autoTranslated={content.autoTranslated}
            label={t("machineTranslatedNote")}
            className="mb-4"
          />
          <RichTextRenderer html={content.body} lang={servedContentLocale(content.locale)} />
        </div>
      </div>
    </div>
  );
  return isProfessionalOnlyPageSlug(slug) ? <ProfessionalOnlyContent>{page}</ProfessionalOnlyContent> : page;
}

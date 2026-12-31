import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { type CmsContent } from "@/lib/cms";
import { publicListCms, shortenCmsUnavailableCache } from "@/lib/cms/public";
import CmsUnavailable from "@/components/cms/CmsUnavailable";
import BlogCard from "@/components/cms/BlogCard";
import { buildMetadata } from "@/lib/seo/metadata";
import JsonLd from "@/components/seo/JsonLd";
import { breadcrumbSchema } from "@/lib/seo/jsonLd";
import { routeContext, type RouteContextParams } from "@/lib/server/routeContext";
import { listingQueryString, type RouteListing } from "@/lib/routeContext";
import ContentFilters from "@/components/cms/ContentFilters";

export const revalidate = 21600;

export async function generateMetadata({ params }: { params: RouteContextParams }): Promise<Metadata> {
  await routeContext(params);
  const t = await getTranslations("content");
  return buildMetadata({
    title: t("blog.metaTitle"),
    description: t("blog.metaDescription"),
    path: "/blog",
  });
}

interface PageProps {
  params: RouteContextParams;
}

export default async function BlogIndexPage({ params }: PageProps) {
  // `?page=&tag=&q=…` arrive in the route context (middleware), not as searchParams,
  // so every listing page is cached like the index itself.
  const { listing } = await routeContext(params);
  const t = await getTranslations("content");
  const page = listing?.page ?? 1;
  const tag = listing?.tag;
  const filtered = Boolean(listing?.query || listing?.service || listing?.year);
  let res: Awaited<ReturnType<typeof publicListCms>>;
  try {
    res = await publicListCms("blog", { page, limit: 12, tag, serviceSlug: listing?.service, year: listing?.year, q: listing?.query });
  } catch {
    // CA4: a localized outage state, never Next's bare 500 page.
    await shortenCmsUnavailableCache();
    return <CmsUnavailable retryHref="/blog" backHref="/" backLabel={t("breadcrumbs.home")} />;
  }
  const items: CmsContent[] = res.items;
  const pagination = res.pagination;

  return (
    <div className="min-h-screen bg-gradient-to-br from-rose-50 via-pink-50 to-white pt-24 pb-20">
      <JsonLd
        data={breadcrumbSchema([
          { name: t("breadcrumbs.home"), path: "/" },
          { name: t("breadcrumbs.blog"), path: "/blog" },
        ])}
      />
      <div className="mx-auto max-w-6xl px-6">
        <Header title={t("blog.title")} subtitle={t("blog.subtitle")} />

        <ContentFilters
          key={JSON.stringify(listing)}
          listing={listing}
          services={res.filters?.services}
          years={res.filters?.years}
        />

        {tag && (
          <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-rose-100 to-pink-100 px-4 py-1.5 text-sm text-rose-700">
            {t("blog.filteredBy")} <span className="font-semibold">#{tag}</span>
            <Link href="/blog" className="text-rose-500 hover:text-rose-700">×</Link>
          </div>
        )}

        <div className="mt-10">
          {items.length === 0 ? (
            <EmptyBlog filtered={filtered} />
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => (
                <BlogCard key={item._id} item={item} basePath="blog" />
              ))}
            </div>
          )}
        </div>

        {pagination.totalPages > 1 && (
          <Pagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            basePath="/blog"
            listing={listing}
          />
        )}
      </div>
    </div>
  );
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-rose-200 via-pink-200 to-orange-200 p-[1.5px] shadow-md shadow-rose-100">
      <div className="relative rounded-[calc(1.5rem-1.5px)] bg-gradient-to-br from-white via-rose-50/50 to-pink-50/50 px-8 py-12">
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-gradient-to-br from-rose-300/30 to-pink-300/30 blur-2xl" />
        <div className="absolute -left-6 bottom-0 h-32 w-32 rounded-full bg-gradient-to-br from-orange-300/30 to-rose-300/30 blur-2xl" />
        <h1 className="relative bg-gradient-to-r from-rose-600 via-pink-500 to-orange-500 bg-clip-text pb-[0.2em] text-4xl font-bold text-transparent md:text-5xl">
          {title}
        </h1>
        <p className="relative mt-3 max-w-xl text-rose-600/80">{subtitle}</p>
      </div>
    </div>
  );
}

async function EmptyBlog({ filtered }: { filtered: boolean }) {
  const t = await getTranslations("content");

  return (
    <div className="rounded-3xl border border-dashed border-pink-300 bg-gradient-to-br from-rose-50 via-pink-50 to-white py-20 text-center">
      <h2 className="text-xl font-semibold text-rose-900">{t(filtered ? "filters.noResultsTitle" : "blog.emptyTitle")}</h2>
      <p className="mt-2 text-sm text-rose-500">{t(filtered ? "filters.noResultsDescription" : "blog.emptyDescription")}</p>
    </div>
  );
}

async function Pagination({ page, totalPages, basePath, listing }: { page: number; totalPages: number; basePath: string; listing?: RouteListing }) {
  const t = await getTranslations("content");
  const link = (p: number) => `${basePath}?${listingQueryString({ ...listing, page: p })}`;
  return (
    <div className="mt-10 flex items-center justify-center gap-2">
      {page > 1 && (
        <Link href={link(page - 1)} className="rounded-xl border border-pink-200 bg-white px-4 py-2 text-sm font-medium text-rose-700 transition hover:bg-rose-50">
          {t("pagination.previous")}
        </Link>
      )}
      <span className="rounded-xl bg-gradient-to-r from-rose-100 to-pink-100 px-4 py-2 text-sm font-medium text-rose-700">
        {t("pagination.pageOf", { page, totalPages })}
      </span>
      {page < totalPages && (
        <Link href={link(page + 1)} className="rounded-xl bg-gradient-to-r from-rose-400 to-pink-500 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-rose-200 transition hover:shadow-lg hover:shadow-rose-300">
          {t("pagination.next")}
        </Link>
      )}
    </div>
  );
}

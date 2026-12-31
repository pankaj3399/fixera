"use client";

import { useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, Search, X } from "lucide-react";
import { useVisiblePathname } from "@/hooks/useVisiblePathname";
import { useCatalogNames } from "@/lib/catalog/catalogNames";
import { humanizeCmsSlug } from "@/lib/cms";
import { MAX_LISTING_QUERY_LENGTH, type RouteListing } from "@/lib/routeContext";

const FIELD_CLASS =
  "h-11 rounded-xl border border-pink-200 bg-white text-sm text-rose-900 outline-none transition focus-visible:border-rose-400 focus-visible:ring-2 focus-visible:ring-rose-200";

/**
 * Search box for the blog, news and FAQ pages, with the blog's service and year
 * filters. The state lives in the URL, so results can be shared and "back"
 * works; it is a plain GET form, so it also works before JavaScript loads.
 */
export default function ContentFilters({
  listing,
  services = [],
  years = [],
}: {
  listing?: RouteListing;
  services?: string[];
  years?: number[];
}) {
  const t = useTranslations("content.filters");
  const { serviceName } = useCatalogNames();
  const pathname = useVisiblePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const serviceOptions = [...new Set([...services, ...(listing?.service ? [listing.service] : [])])]
    .map((slug) => {
      const name = serviceName(slug);
      return { slug, label: name === slug ? humanizeCmsSlug(slug) : name };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  const yearOptions = [...new Set([...years, ...(listing?.year ? [listing.year] : [])])].sort((a, b) => b - a);

  const apply = (form: HTMLFormElement) => {
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form)) {
      if (typeof value === "string" && value.trim()) params.set(name, value.trim());
    }
    const query = params.toString();
    startTransition(() => router.push(query ? `${pathname}?${query}` : pathname));
  };

  return (
    <form
      role="search"
      method="get"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        apply(event.currentTarget);
      }}
      className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
    >
      {listing?.tag && <input type="hidden" name="tag" value={listing.tag} />}
      <div className="relative min-w-0 flex-1 sm:min-w-64">
        <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-rose-400" />
        <input
          type="search"
          name="q"
          defaultValue={listing?.query ?? ""}
          maxLength={MAX_LISTING_QUERY_LENGTH}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchLabel")}
          className={`${FIELD_CLASS} w-full pl-10 pr-3 placeholder:text-rose-400`}
        />
      </div>
      {serviceOptions.length > 0 && (
        <select
          name="service"
          defaultValue={listing?.service ?? ""}
          aria-label={t("serviceLabel")}
          onChange={(event) => event.currentTarget.form && apply(event.currentTarget.form)}
          className={`${FIELD_CLASS} px-3`}
        >
          <option value="">{t("allServices")}</option>
          {serviceOptions.map(({ slug, label }) => (
            <option key={slug} value={slug}>{label}</option>
          ))}
        </select>
      )}
      {yearOptions.length > 0 && (
        <select
          name="year"
          defaultValue={listing?.year ?? ""}
          aria-label={t("yearLabel")}
          onChange={(event) => event.currentTarget.form && apply(event.currentTarget.form)}
          className={`${FIELD_CLASS} px-3`}
        >
          <option value="">{t("allYears")}</option>
          {yearOptions.map((year) => (
            <option key={year} value={year}>{year}</option>
          ))}
        </select>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 px-5 text-sm font-semibold text-white shadow-md shadow-rose-200 transition hover:shadow-lg disabled:opacity-70"
      >
        {pending && <Loader2 size={16} aria-hidden className="animate-spin" />}
        {t("search")}
      </button>
      {(listing?.query || listing?.service || listing?.year) && (
        <Link href={pathname} className="inline-flex h-11 items-center gap-1 px-2 text-sm font-medium text-rose-600 hover:text-rose-800">
          <X size={14} aria-hidden /> {t("clear")}
        </Link>
      )}
    </form>
  );
}

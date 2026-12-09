"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Footer link shown only to a signed-in professional. The server render and
 * the auth check both render nothing, so customers and visitors never see it
 * flash.
 */
export function ProfessionalOnlyLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading || user?.role !== "professional") return null;
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

/**
 * Holds back a professional-only page until the session is known. AuthContext
 * sends visitors to login and other roles away (lib/auth/routeAccess.ts); this
 * keeps the content off screen until then. Admins may read it too.
 */
export function ProfessionalOnlyContent({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const allowed = !loading && (user?.role === "professional" || user?.role === "admin");
  if (!allowed) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center pt-24" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }
  return <>{children}</>;
}

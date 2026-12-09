import { product } from "@repo/core/product";
import { PHASES, completedPhaseCount, type PhaseStatus } from "@repo/core/roadmap";
import { buttonClassName } from "@repo/ui/button";
import { cn } from "@repo/ui/cn";
import { ArrowRight, Circle, CircleCheck, CircleDot, Code, Cpu, Lock, type LucideIcon } from "lucide-react";
// Plain next/link: URLs carry no locale prefix, so the marketing page needs no i18n client code.
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ProductMark } from "@/components/product-mark";
import { resolveLocale } from "@/i18n/locale";
import { signupMode } from "@/lib/signup-policy";

const PRINCIPLES: { key: "privacy" | "local" | "open"; icon: LucideIcon }[] = [
  { key: "privacy", icon: Lock },
  { key: "local", icon: Cpu },
  { key: "open", icon: Code },
];

const STATUS_STYLE: Record<PhaseStatus, { icon: LucideIcon; className: string }> = {
  done: { icon: CircleCheck, className: "text-success-text" },
  inProgress: { icon: CircleDot, className: "text-accent-text" },
  planned: { icon: Circle, className: "text-label-secondary" },
};

/**
 * Public landing page. A static server component with no client JavaScript of
 * its own, so it stays fast. Every statement about features is either true
 * today or explicitly marked by the roadmap below.
 */
export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  await resolveLocale(params);
  const t = await getTranslations("Landing");
  const roadmap = await getTranslations("Roadmap");
  // Read at build time; the page stays static.
  const inviteOnly = signupMode() === "allowlist";

  return (
    <div className="min-h-dvh bg-content">
      <header className="mx-auto flex h-14 max-w-5xl items-center gap-6 px-6">
        <Link href="/" className="flex items-center gap-2 text-headline text-label">
          <ProductMark className="size-5 text-accent" />
          {product.name}
        </Link>
        <nav aria-label={t("nav.roadmap")} className="ml-auto flex items-center gap-5 text-body">
          <a href="#principles" className="text-label-secondary hover:text-label max-sm:hidden">
            {t("nav.principles")}
          </a>
          <a href="#roadmap" className="text-label-secondary hover:text-label max-sm:hidden">
            {t("nav.roadmap")}
          </a>
          <Link href="/sign-in" className={buttonClassName({ variant: "secondary" })}>
            {t("nav.signIn")}
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-5xl px-6 pt-16 pb-20 sm:pt-28 sm:pb-24">
          <p className="inline-flex items-center gap-2 rounded-full border border-separator px-3 py-1 text-callout text-label-secondary">
            <span aria-hidden className="size-1.5 rounded-full bg-accent" />
            {t("status", { done: completedPhaseCount(), total: PHASES.length })}
          </p>
          <h1 className="mt-6 max-w-[19ch] text-[2.25rem] leading-[1.1] font-bold tracking-[-0.024em] text-balance text-label sm:text-display">
            {t("headline")}
          </h1>
          <p className="mt-6 max-w-[58ch] text-lede text-pretty text-label-secondary">{t("lede")}</p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href={inviteOnly ? "/sign-in" : "/sign-up"}
              className={buttonClassName({ variant: "primary", size: "lg" })}
            >
              {inviteOnly ? t("primaryCtaInvite") : t("primaryCta")}
              <ArrowRight aria-hidden />
            </Link>
            <a href="#roadmap" className={buttonClassName({ variant: "secondary", size: "lg" })}>
              {t("secondaryCta")}
            </a>
          </div>
          <p className="mt-4 max-w-[58ch] text-callout text-label-secondary">
            {inviteOnly ? t("previewNoteInvite") : t("previewNote")}
          </p>
        </section>

        <section id="principles" aria-labelledby="principles-heading" className="scroll-mt-4 border-t border-separator">
          <div className="mx-auto max-w-5xl px-6 py-20">
            <h2 id="principles-heading" className="text-title-1">
              {t("principles.heading")}
            </h2>
            <p className="mt-2 max-w-[60ch] text-body text-label-secondary">{t("principles.intro")}</p>
            <div className="mt-10 grid gap-10 md:grid-cols-3 md:gap-10">
              {PRINCIPLES.map(({ key, icon: Icon }) => (
                <div key={key}>
                  <Icon aria-hidden className="size-5 text-accent-text" strokeWidth={1.75} />
                  <h3 className="mt-3 text-title-3">{t(`principles.${key}.title`)}</h3>
                  <p className="mt-2 text-body leading-relaxed text-label-secondary">
                    {t(`principles.${key}.description`)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section
          id="roadmap"
          aria-labelledby="roadmap-heading"
          className="scroll-mt-4 border-t border-separator bg-window"
        >
          <div className="mx-auto max-w-5xl px-6 py-20">
            <h2 id="roadmap-heading" className="text-title-1">
              {t("roadmap.heading")}
            </h2>
            <p className="mt-2 max-w-[60ch] text-body text-label-secondary">{t("roadmap.intro")}</p>
            <ol className="mt-10 divide-y divide-separator overflow-hidden rounded-lg border border-separator bg-content">
              {PHASES.map((phase) => {
                const { icon: StatusIcon, className } = STATUS_STYLE[phase.status];
                return (
                  <li
                    key={phase.key}
                    className="grid grid-cols-[2rem_1fr] gap-x-3 gap-y-2 px-5 py-4 sm:grid-cols-[2rem_1fr_9rem] sm:items-center"
                  >
                    <span className="text-title-3 font-medium text-label-secondary tabular-nums">{phase.number}</span>
                    <div className="min-w-0">
                      <h3 className="text-headline">{roadmap(`phases.${phase.key}.title`)}</h3>
                      <p className="mt-0.5 text-body text-label-secondary">
                        {roadmap(`phases.${phase.key}.description`)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "col-start-2 inline-flex items-center gap-1.5 text-callout font-medium sm:col-start-3 sm:justify-end",
                        className,
                      )}
                    >
                      <StatusIcon aria-hidden className="size-3.5" />
                      {roadmap(`status.${phase.status}`)}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      </main>

      <footer className="border-t border-separator">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-callout text-label-secondary">
          <p>
            © {new Date().getFullYear()} {product.name} contributors.{" "}
            {product.repository.isPublic ? t("footer.license") : t("footer.sourcePending")}
          </p>
          {product.repository.isPublic && (
            <a href={product.repository.url} className="hover:text-label">
              {t("footer.repository")}
            </a>
          )}
        </div>
      </footer>
    </div>
  );
}

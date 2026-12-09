import { product } from "@repo/core/product";
import Link from "next/link";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";
import { ProductMark } from "@/components/product-mark";
import { resolveLocale } from "@/i18n/locale";

/** Narrow, centered frame for sign-in, sign-up and password pages. */
export default async function AuthLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  await resolveLocale(params);
  const { Auth, AuthErrors, Validation, Common } = await getMessages();

  return (
    <NextIntlClientProvider messages={{ Auth, AuthErrors, Validation, Common }}>
      <div className="flex min-h-dvh flex-col bg-window">
        <header className="flex h-14 items-center px-6">
          <Link href="/" className="flex items-center gap-2 text-headline text-label">
            <ProductMark className="size-5 text-accent" />
            {product.name}
          </Link>
        </header>
        <main className="flex flex-1 justify-center px-4 pt-[6vh] pb-16">
          <div className="w-full max-w-[22rem]">{children}</div>
        </main>
      </div>
    </NextIntlClientProvider>
  );
}

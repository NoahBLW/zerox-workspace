import Link from "next/link";
import "./globals.css";

// Fallback for requests the locale proxy does not handle. Localized 404s live in app/[locale]/not-found.tsx.
export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body className="flex min-h-dvh items-center justify-center p-6 text-center">
        <div>
          <h1 className="text-title-2">Page not found</h1>
          <p className="mt-2 text-body text-label-secondary">
            <Link href="/" className="text-accent-text underline-offset-2 hover:underline">
              Go to the start page
            </Link>
          </p>
        </div>
      </body>
    </html>
  );
}

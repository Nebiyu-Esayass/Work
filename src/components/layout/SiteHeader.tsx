import Link from "next/link";

export function SiteHeader({ showAdminLink = true }: { showAdminLink?: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur">
      <div className="container mx-auto flex items-center justify-between px-4 py-4">
        <Link href="/" className="flex items-center gap-3 focus:outline-none focus:ring-2 focus:ring-ring rounded-md">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-white shadow-sm"
          >
            <svg viewBox="0 0 60 40" className="h-5 w-7">
              <rect width="60" height="40" fill="#ffffff" />
              <rect width="15" height="40" fill="#d80621" />
              <rect x="45" width="15" height="40" fill="#d80621" />
              <path
                fill="#d80621"
                d="M30 7l2.2 5.2 3.3-1.7-1.1 5.1 4.1 1.2-4.1 3.1 1.2 4.1-4.4-1.2-.9 7.2h-1.2l-.9-7.2-4.4 1.2 1.2-4.1-4.1-3.1 4.1-1.2-1.1-5.1 3.3 1.7L30 7Z"
              />
              <path fill="#d80621" d="M29.3 27h1.4v6h-1.4z" />
            </svg>
          </span>
          <div>
            <span className="block text-base font-bold tracking-tight text-foreground">
              Canada Work Opportunity
            </span>
            <span className="block text-xs text-muted-foreground">
              Secure Application Portal
            </span>
          </div>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-5">
          <Link
            href="/"
            className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Overview
          </Link>
          <Link
            href="/application"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Apply Now
          </Link>
          {showAdminLink && (
            <Link
              href="/admin"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Admin
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}

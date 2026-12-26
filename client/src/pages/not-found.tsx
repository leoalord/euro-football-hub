import { Link } from "wouter";
import { SiteFooter, SiteHeader } from "@/components/site-shell";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main className="max-w-7xl mx-auto px-4 py-16">
        <h1 className="font-display text-3xl font-semibold text-foreground">Page not found</h1>
        <p className="mt-3 text-base text-muted-foreground">
          There is nothing at this address. <Link href="/" className="text-primary underline underline-offset-2">Go to the league tables</Link>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}

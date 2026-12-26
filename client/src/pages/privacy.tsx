import { Link } from "wouter";

export default function Privacy() {
  return (
    <main className="min-h-screen bg-background max-w-2xl mx-auto px-4 py-10 space-y-4 text-sm leading-relaxed text-foreground/90">
      <Link href="/" className="text-muted-foreground underline hover:text-foreground">Back to the tables</Link>
      <h1 className="text-xl font-bold text-foreground">Privacy</h1>
      <p>
        This site counts visits with Umami, an analytics service. It records the page viewed, the site you came from, your
        browser, device type, language and approximate location. It doesn't use cookies, and we don't ask for or store your name or email.
      </p>
      <p>
        Our server logs also note the browser type for each page load, so we can tell people from bots. Our hosting company
        handles your IP address in order to deliver the site.
      </p>
      <p>
        Your browser keeps a copy of the latest tables so the site opens quickly. Team logos and news pictures load from ESPN
        and the BBC, and fonts load from Google, so those companies receive your IP address when you visit.
      </p>
    </main>
  );
}

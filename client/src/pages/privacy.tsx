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
        Umami also counts a few actions: jumping to a league, opening a league or cup page, scrolling a league's side panel
        for the first time on a page view (or opening the rest of it on a phone), and following a news link or the source of an update. The only details we add are the name of the league or
        cup and, for links, the site they lead to, such as espn.com. We don't send the story you opened. If your browser
        blocks Umami, nothing is counted and the site works the same.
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

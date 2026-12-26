import { Switch, Route, Router, useLocation } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Dashboard from "@/pages/dashboard";
import LeagueDetail from "@/pages/league-detail";
import EuropeanCups from "@/pages/european-cups";
import Privacy from "@/pages/privacy";
import NotFound from "@/pages/not-found";
import { ThemeProvider } from "next-themes";
import { useEffect } from "react";


function AppRouter() {
  const [path] = useLocation();
  // Every page opens at the top, not where the last one was scrolled to
  useEffect(() => { window.scrollTo(0, 0); }, [path]);
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/league/:slug" component={LeagueDetail} />
      <Route path="/cups" component={EuropeanCups} />
      <Route path="/cup/:slug" component={EuropeanCups} />
      <Route path="/privacy" component={Privacy} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="efh-theme">
        <TooltipProvider>
          <Toaster />
          <Router hook={useHashLocation}>
            <AppRouter />
          </Router>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;

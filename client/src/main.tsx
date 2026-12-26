import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./competitions.css";

if (!window.location.hash) {
  window.location.hash = "#/";
}

// A few teams have no dark-background logo: show the normal one instead.
window.addEventListener("error", event => {
  const img = event.target;
  if (img instanceof HTMLImageElement && img.src.includes("/teamlogos/soccer/500-dark/")) img.src = img.src.replace("/500-dark/", "/500/");
}, true);

createRoot(document.getElementById("root")!).render(<App />);

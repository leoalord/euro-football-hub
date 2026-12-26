import { useTheme } from "next-themes";

/** ESPN supplies separate crest variants for light and dark backgrounds. */
export function TeamCrest({ src, className }: { src: string; className: string }) {
  const { theme } = useTheme();
  const logo = theme === "dark" ? src : src.replace("/500-dark/", "/500/");
  return <img src={logo} alt="" className={className} loading="lazy" crossOrigin="anonymous" />;
}

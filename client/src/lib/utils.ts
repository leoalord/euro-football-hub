import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Lets the two names too long for a phone column break at a sensible place, with a hyphen. */
export const breakable = (team: string) => team.replace("Mönchengladbach", "Mönchen\u00adgladbach").replace("Internazionale", "Inter\u00adnazionale");

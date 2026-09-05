import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * `24` → `"24th"`. For "the 24th Tournament, the 27th Seminar".
 *
 * Here rather than beside either caller because the landing page and the
 * program header print the same phrase, and two copies of the teens special
 * case is two chances to publish "the 23rd Seminar" as "the 23th".
 */
export function ordinal(n: number): string {
  const rem100 = n % 100
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`
}

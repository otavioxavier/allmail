/**
 * Does the (sanitized) email define its own colors? `<style>` blocks are removed by the sanitizer, so only inline
 * styles and legacy attributes can set colors. Such emails were designed for a light canvas and stay light;
 * emails without any color (plain text, unstyled HTML) follow the app theme.
 */
const OWN_COLORS = /(?:^|[\s;"'])(?:color|background(?:-color|-image)?)\s*:|\sbgcolor\s*=|\sbackground\s*=|<font\b[^>]*\scolor\s*=|\stext\s*=\s*["']?#/i

export function hasOwnColors(html: string): boolean {
  return OWN_COLORS.test(html)
}

/** Same values as `--background` / `--foreground` in `.dark` (src/index.css). */
export const DARK_CANVAS = { bg: "oklch(0.145 0 0)", fg: "oklch(0.985 0 0)", link: "oklch(0.75 0.13 255)" }

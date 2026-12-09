import { ACCENT_COLORS, DEFAULT_ACCENT, SIDEBAR_WIDTH } from "@repo/core/preferences";
import { storageKey } from "@repo/core/product";

/**
 * Runs in <head> before the first paint and applies stored preferences to
 * <html>: dark class, accent, sidebar width/collapse and platform (for
 * shortcut glyphs). Doing this before React hydrates avoids a flash of the
 * wrong theme and layout shift (CLS). It reads browser storage only — no
 * network, no cookies — and silently falls back to defaults on any error.
 *
 * Keep it dependency-free ES5; it is inlined as a string. Covered by
 * preferences-script.test.ts.
 */
export const PREFERENCES_SCRIPT = `(function(){var d=document.documentElement;try{var n=navigator,p=(n.userAgentData&&n.userAgentData.platform)||n.platform||n.userAgent||"";d.setAttribute("data-platform",/mac|iphone|ipad|ipod/i.test(p)?"mac":"other");var s=localStorage,t=s.getItem(${JSON.stringify(storageKey("theme"))});var k=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);d.classList.toggle("dark",k);d.style.colorScheme=k?"dark":"light";var a=s.getItem(${JSON.stringify(storageKey("accent"))});if(a&&a!==${JSON.stringify(DEFAULT_ACCENT)}&&${JSON.stringify(ACCENT_COLORS)}.indexOf(a)>=0)d.setAttribute("data-accent",a);var b=JSON.parse(s.getItem(${JSON.stringify(storageKey("sidebar"))})||"null");if(b&&typeof b==="object"){if(typeof b.width==="number"&&isFinite(b.width))d.style.setProperty("--zx-sidebar-width",Math.round(Math.min(${SIDEBAR_WIDTH.max},Math.max(${SIDEBAR_WIDTH.min},b.width)))+"px");if(b.collapsed===true)d.setAttribute("data-sidebar","collapsed");}}catch(e){}})();`;

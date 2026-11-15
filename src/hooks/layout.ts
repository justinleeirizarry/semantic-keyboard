// Page layout that depends on measured sizes: the fixed keyboard at the bottom, the chart above it, the side panel.
import { useEffect, useState, type RefObject } from "react";

/** With the "What?" panel open the keyboard moves left beside it; if it no longer fits there, shrink it a little. */
export function useKeyboardScale(panelOpen: boolean) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => {
      const w = window.innerWidth;
      if (!panelOpen || w < 1024) return setScale(1);
      const drawn = w >= 1280 ? 960 : 864;   // the PT-1's width at its own xl / lg scale
      setScale(Math.min(1, (w - 448 - 24) / drawn));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [panelOpen]);
  return scale;
}

/** Publish an element's height as a CSS variable on the page (the fixed keyboard's, so content can leave room). */
export function useHeightVar(box: RefObject<HTMLElement | null>, name: string) {
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty(name, `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, [box, name]);
}

/** Whether the page has scrolled. Shrinking the stage changes the page height, so two thresholds avoid flicker. */
export function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled((was) => (was ? window.scrollY > 8 : window.scrollY > 80));
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return scrolled;
}

/** Call `onEscape` when Escape is pressed, while `active`. */
export function useEscape(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onEscape(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, onEscape]);
}

/** Fit the chart to the space between its top edge and the keyboard, so nothing runs under the keyboard at any window
 *  size. Measured with the page at rest (not while the sticky word bar is compacted by scrolling). Re-measures when
 *  `layout` changes (panel opened, view switched). Undefined on phones: they scroll anyway, so the chart keeps its own
 *  shape. */
export function useChartHeight(chart: RefObject<HTMLElement | null>, keyboard: RefObject<HTMLElement | null>,
                               page: RefObject<HTMLElement | null>, shown: boolean, layout: string) {
  const [height, setHeight] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!shown) return;
    const fit = () => {
      const el = chart.current, kb = keyboard.current;
      if (window.innerWidth < 640) return setHeight(undefined);
      if (!el || !kb || window.scrollY > 8) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const avail = Math.floor(window.innerHeight - kb.offsetHeight - 12 - top);
      setHeight(Math.max(170, Math.min(300, avail)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (page.current) ro.observe(page.current);
    if (keyboard.current) ro.observe(keyboard.current);
    window.addEventListener("resize", fit);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, [chart, keyboard, page, shown, layout]);
  return height;
}

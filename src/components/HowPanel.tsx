// The "What?" panel: a slide-up sheet on phones and tablets, a full-height side panel on desktop
// (where lg:pr pushes the page and keyboard left, so nothing is covered).
import HowItWorks, { type Explanation } from "./HowItWorks";
import { PRESS } from "../lib/ui";

const LINK = "underline underline-offset-2 hover:text-foreground";

export default function HowPanel({ explain, onClose }: { explain: Explanation | null; onClose: () => void }) {
  return (
    <>
      <button type="button" aria-label="Close panel" tabIndex={-1} onClick={onClose}
              className="fixed inset-0 z-[45] bg-foreground/25 animate-in fade-in-0 duration-200 lg:hidden" />
      <aside className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col overflow-auto overscroll-contain rounded-t-2xl
                        border-t border-rule bg-background px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-left
                        shadow-[0_-8px_24px_-8px_rgb(31_30_36/0.18)] animate-in slide-in-from-bottom-8 fade-in-0 duration-200
                        lg:inset-x-auto lg:right-4 lg:top-4 lg:bottom-4 lg:max-h-none lg:w-[26rem] lg:rounded-xl lg:border
                        lg:p-6 lg:shadow-[0_8px_24px_-8px_rgb(31_30_36/0.18)] lg:slide-in-from-bottom-0 lg:slide-in-from-right-2"
             aria-label="How it works">
        {/* grab handle (phones only) */}
        <div aria-hidden className="mx-auto mb-3 h-1 w-10 shrink-0 rounded-full bg-rule lg:hidden" />
        <div className="mb-5 flex shrink-0 items-center justify-between">
          <h2 className="section-label">how it works</h2>
          <button type="button" className={`-mr-2 grid size-8 place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-rule/60 ${PRESS}`}
            onClick={onClose} aria-label="Close panel">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="flex-1"><HowItWorks x={explain} /></div>
        <footer className="mt-8 shrink-0 border-t border-rule pt-4 text-xs leading-relaxed text-muted-foreground">
          <p>
            Keyboard drawing by <a className={LINK} href="https://fossheim.io/">Sarah Fossheim</a>, from
            their <a className={LINK} href="https://codepen.io/fossheim/pen/VweaNYW">CSS PT-1</a>.
          </p>
          <p className="mt-1">
            Code on GitHub: <a className={LINK} href="https://github.com/justinleeirizarry/semantic-keyboard">keyboard</a>
            {" · "}<a className={LINK} href="https://github.com/justinleeirizarry/pt1-system-one">model training</a>.
            Model: <a className={LINK} href="https://huggingface.co/actuallywolverine/toney-soprano">Toney Soprano</a> on Hugging Face.
          </p>
        </footer>
      </aside>
    </>
  );
}

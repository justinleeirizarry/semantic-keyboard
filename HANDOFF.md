# Handoff: PT-1 Semantic Keyboard

Read this first, then `README.md`. The model behind the app lives in `~/Developer/pt1-system-one` (its own
`HANDOFF.md` is the full lab notebook: data, training runs, evals, results). This file is about the app and what's
next.

## What it is

A browser instrument modelled on the Casio PT-1 whose 30 keys play **words instead of notes**. A small "System One"
model (MiniLM, int8 ONNX, 23 MB) runs entirely in the player's browser: no server, no API calls. A personal,
free, non-commercial project and a portfolio piece; the user's blog draft
(`~/Developer/machine-learning-article`) argues that meaning is the *geometry of directions* between words, and the
app is meant to be the playable version of that idea.

## Where things stand (2026-11-08)

**App (`~/Developer/pt1`, git, branch main):** Vite + React 19 + TypeScript + Tailwind v4.
- The keyboard UI is ported from the user's earlier demo (`~/Developer/website/app/(keyboard)/keyboard`). **Its
  look is the user's design: don't change `Keyboard.tsx` / `keyboard.css` visually without asking.** Two bug fixes
  went in (black-key row swallowed clicks on white keys; `aria-hidden` hid the keyboard from assistive tech).
- Engine in a Web Worker (`src/engine/`): WordPiece tokenizer + onnxruntime-web (CPU wasm build) scorer, both
  parity-tested against Python; candidates from ConceptNet Numberbatch vectors; per-key choice; think-ahead after
  every note (~0.4-0.5 s in desktop Chrome) with an instant similarity-based fallback.
- Two key mappings, switch under the title:
  - **Melody (default, "relational")**: the interval from the previous key picks a band of similarity to the last
    word (<= 2 semitones close 0.30-0.55, 3-6 related 0.18-0.30, 7+ far 0.08-0.18, synonym zone > 0.55 excluded;
    calibrated with `pt1-system-one/tools/calibrate_bands.py`); direction pulls tone up (right) or down (left).
  - **Pitch ("absolute")**: each key has a fixed tone, left dark/deep, right light/bright.
- Visuals (outside the keyboard): the **notes vs words chart** (notes played vs word tone; in Melody the word line
  follows the tune's shape), the **"how it works"** panel (plain story of the last note, a rings picture of the
  candidates, numbers behind "Show the numbers"), plain-language history tags.
- `window.__pt1` debug hook: chain, seq, decisions, last decision, current step with candidates.

**Model (`~/Developer/pt1-system-one`, not under git):** shipped model is v5 seed 0 (`runs/minilm_v5_s0`); the
bundle the app loads is `export/pt1-v5/` (copied into `pt1/public/model/`, which is git-ignored): `model.int8.onnx`,
`tokenizer.json`, `temps.json`, `word_ratings.json` (6,132 playable words x 15 ratings, Claude-generated),
`word_vectors.bin/.json` (Numberbatch, 300-d, float16). Docs ready to publish: `model_card.md`, `README.md`,
`APP_PLAN.md`.

**Key numbers:** app next word: picks a word people actually associate next 65% of the time among 29 related
candidates (random 11%); keyboard eval next word 100%, timbre 73%, new rating scales 92% within one level; honest
on unanswerable questions (confidence 0.52 vs 0.35 ideal, was 0.70). Melody agent test: repeats stay close
(similarity ~0.42), octave leaps jump (~0.13), rising scales brighten every step, synonym picks 0% (Pitch: 29-71%).

## Run and test

```
cd ~/Developer/pt1
pnpm install
mkdir -p public/model && cp ../pt1-system-one/export/pt1-v5/* public/model/
pnpm dev                          # http://localhost:5173
npx vitest run                    # tokenizer + model parity, relational-mode logic (13 tests)
npx playwright test               # an agent plays the real app (smoke + melody patterns); prints word paths
```

The Playwright tests are the "agent testing" harness: they press keys, read `window.__pt1`, and check behaviour
(e.g. `tests/e2e/relational.pw.ts` plays repeated notes, leaps and scales and measures the word paths). They need a
1920x1080 viewport (the keyboard is wider than 1280 px). Playwright and its Chromium are already installed on the
user's Mac. To test a deployed copy instead of a local build: `PT1_URL=https://<site> npx playwright test`. For the
phone check, Playwright's device emulation (e.g. `devices["iPhone 15"]`) covers layout and touch; real speed needs a
real phone. Screenshots (`page.screenshot`) can be read back to check layouts visually.

## Next steps, in order

**No more training is required**: the model (v5) is done. Retraining appears below only as an optional fix (item 6);
the "proposed next" lists in `pt1-system-one/HANDOFF.md` are history, not a to-do list.

1. **Hosting** (needs the user present for accounts). Decided shape: app on **Cloudflare Pages** (own domain,
   free, no bandwidth limits), model bundle on **Hugging Face Hub** (free, versioned, CORS ready) with
   `model_card.md` as its page. Point the app at it with `VITE_MODEL_BASE`. Use versioned paths and long-lived cache
   headers. First visit downloads ~31 MB raw (~25 MB compressed): model 23 MB, onnxruntime wasm 14.8 MB raw
   (3.9 MB gzipped), vectors 3.7 MB. Optional: int8 vectors (~1.9 MB).
   **Hugging Face checklist:** user logs in once (`hf auth login`, their token -- never paste it into the chat);
   create the repo `<user>/<model-name>`; upload `export/pt1-v5/*` plus `model_card.md` as `README.md` (fill in the
   name; licence field is CC BY-NC-SA 4.0 unless the user changes it); optionally the fp32 `runs/minilm_v5_s0/onnx/
   model.onnx` (91 MB) for fine-tuning; never upload `data/props.npy` or anything else derived from the Warriner
   ratings. Point the app at a pinned revision: `VITE_MODEL_BASE=https://huggingface.co/<user>/<repo>/resolve/<commit>/`.
   Optional: publish the Claude word ratings (`data/llm_labels/`) as a dataset repo -- check Anthropic's terms first.
2. **Name the model** (left open on purpose). It becomes the HF repo name and the model card title; the app stays
   "PT-1 Semantic Keyboard". Ideas: **Osgood** (Charles Osgood, *The Measurement of Meaning*, 1957: words placed in a
   "semantic space" along good-bad / strong-weak / active-passive directions -- the ancestors of the valence /
   dominance / arousal ratings the model learned; Claude's favourite), **Saussure** ("in language there are only
   differences": meaning as relations, the user's thesis), **Firth** ("you shall know a word by the company it
   keeps"), Köhler / Maluma / Takete (bouba-kiki, sound-shape correspondence), Semitone (semantic + semitone),
   **Brier** (Glenn Brier, 1950, the Brier score for probability forecasts: names the model's calibrated, honest
   confidence -- the System One contract; if chosen, add the Brier score to the evals, which so far report ECE and
   NLL only).
   Check Hugging Face and GitHub for clashes before choosing.
3. **Phone check**: layout (the page now has the chart between title and word) and think-ahead speed on a phone.
4. **Tuning by ear with the user**: band edges, direction strength (`DIRECTION_WEIGHT` in `brain.ts`), the mode
   slider's randomness. Some far leaps land oddly (e.g. "waffle").
5. **Stage 3 (shapes -> shapes)**: when a motif repeats from a new note, reuse its word steps as vector offsets
   (analogy arithmetic), the model picking the nearest playable word that still continues the chain. See
   `pt1-system-one/APP_PLAN.md`.
6. **Coherence**: v5 traded chain coherence (89% -> 82%) for better next-word picks. If drifting chains bother the
   user, add near-miss coherence questions in `pt1-system-one/make_questions.py` and retrain (~2 h local).
7. **Show the work**: model card on HF, public repos with results, blog write-up linking the app and the
   "geometry of directions" argument; optional Docker inference API later.

## Things to know

- **Credits/licences** (must appear in the app and model card): Warriner et al. 2013 (CC BY-NC-ND; used for
  training only, never ship `data/props.npy`), LWOW (CC BY 4.0), ConceptNet Numberbatch (CC BY-SA 4.0, shipped
  vectors), GloVe (PDDL), wordfreq, all-MiniLM-L6-v2 (Apache 2.0), word ratings generated with Claude, Satoshi font.
  Model card licence field set to CC BY-NC-SA 4.0 (the user may revise).
- **API spend so far ~$20** (Claude Opus 5.5 labelling via the Batch API; the Console's Usage page is
  authoritative). The key is `ANTHROPIC_API_KEY` in the user's shell; the user confirmed it's the right account.
  Long LLM requests must be streamed (non-streaming ones were dropped mid-request on this network).
- Ask before spending money or starting runs over ~1 hour; the user often steps away, so long runs go in the
  background with `caffeinate -i`.
- Speak plainly in the UI and in explanations: the user found jargon (semitones, similarity bands, log-probabilities)
  confusing; tone, left/right, near/far work.

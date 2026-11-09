# Handoff: Semantic Keyboard

Read this first, then `README.md`. The model behind the app lives in `~/Developer/pt1-system-one` (its own
`HANDOFF.md` is the full lab notebook: data, training runs, evals, results). This file is about the app and what's
next.

## What it is

A browser instrument inspired by the Casio PT-1 whose 30 keys play **words instead of notes**. A small "System One"
model (MiniLM, int8 ONNX, 23 MB) runs entirely in the player's browser: no server, no API calls. A personal,
free, non-commercial project and a portfolio piece; the user's blog draft
(`~/Developer/machine-learning-article`) argues that meaning is the *geometry of the directions* that make up its
parts, not the words themselves, and that music works the same way (a melody is a shape of intervals, recognisable in
any key). The app is meant to be the playable version of that idea.

## Where things stand (2026-11-09)

**Repos (both private on GitHub, account justinleeirizarry):**
- `semantic-keyboard` <- `~/Developer/pt1` (the app; `light-redesign` merged into `main`)
- `pt1-system-one` <- `~/Developer/pt1-system-one` (the model workshop; under git since 2026-11-09). Large and
  restricted files stay out (`.gitignore`): downloads, trained runs, the exported bundle, and `data/` except the
  Claude ratings -- `data/props.npy` holds the Warriner norms, which may not be redistributed.

**App:** Vite + React 19 + TypeScript + Tailwind v4.
- The keyboard UI is ported from the user's earlier demo. **Its look is the user's design: don't change
  `Keyboard.tsx` / `keyboard.css` visually without asking.** Two bug fixes went in (black-key row swallowed clicks on
  white keys; `aria-hidden` hid the keyboard from assistive tech). The page around it had a light redesign (PT-1
  palette, page fits the window).
- Engine in a Web Worker (`src/engine/`): WordPiece tokenizer + onnxruntime-web (CPU WebAssembly build) scorer, both
  parity-tested against Python; candidates from ConceptNet Numberbatch vectors; per-key choice; think-ahead after
  every note (~0.4-0.5 s in desktop Chrome) with an instant similarity-based fallback.
- Two key mappings, switch under the title:
  - **Melody (default, "relational")**: the interval from the previous key picks a band of similarity to the last
    word (<= 2 semitones close 0.30-0.55, 3-6 related 0.18-0.30, 7+ far 0.08-0.18, synonym zone > 0.55 excluded;
    calibrated with `pt1-system-one/tools/calibrate_bands.py`); direction pulls tone up (right) or down (left).
  - **Pitch ("absolute")**: each key has a fixed tone, left dark/deep, right light/bright.
- Visuals (outside the keyboard): the **notes vs words chart**, the **"how it works"** panel (plain story of the last
  note, rings picture of the candidates, numbers behind "Show the numbers"), plain-language history tags.
- `window.__pt1` debug hook: chain, seq, decisions, last decision, current step with candidates.

**Model:** shipped v5 seed 0 (`runs/minilm_v5_s0`); the bundle the app loads is `export/pt1-v5/` (copied into
`pt1/public/model/`, git-ignored): `model.int8.onnx`, `tokenizer.json`, `temps.json`, `word_ratings.json` (6,132
playable words x 15 dimensions, **all Claude ratings**), `word_vectors.bin/.json` (Numberbatch subset, float16).
Docs: `model_card.md` (revised after review: per-file licences, accurate provenance), `LICENSE`, `README.md`,
`APP_PLAN.md`.

**Key numbers:** app next word: among 29 related candidates, the top pick is a word the LLM free-association data
(LWOW) links next 65% of the time (random 11%); keyboard eval next word 100% (20 questions), timbre 73%, new rating
scales 92% within one level; honest on unanswerable questions (confidence 0.52 vs 0.35 for an even spread, was 0.70).
Melody agent test: repeats stay close (similarity ~0.42), octave leaps jump (~0.13), rising scales brighten every
step, synonym picks 0% (Pitch: 29-71%).

## Run and test

```
cd ~/Developer/pt1
pnpm install
mkdir -p public/model && cp ../pt1-system-one/export/pt1-v5/* public/model/
pnpm dev                          # http://localhost:5173
npx vitest run                    # tokenizer + model parity, relational-mode logic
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

1. **Main feature: shapes -> shapes, as moves along named directions.** The user's thesis made playable: the shape of
   what you play becomes the shape of the word path, and a repeated (or transposed) motif replays the same shape of
   moves from a different word.

   *Evidence (`pt1-system-one/tools/experiment_offsets*.py`, committed):*
   - Replaying a raw word-vector arrow (target = current + (b - a), "king - man + woman" style) does **not** work
     here: replayed steps align 0.03 with the original (random 0.00), and even the best playable word only reaches
     0.13 -- the 6,132-word vocabulary doesn't sit in most of the 300 directions. Don't build that.
   - Describing a step by its **move along 5 directions learned from the ratings** (brightness, warmth, energy =
     arousal, weight, mood = valence; ridge regression of the Claude ratings on the Numberbatch vectors, r 0.80-0.90)
     **does** replay: move match 0.74 on average, 66% above 0.7, vs 0.00 for a random neighbour. Example:
     outrage -> fear replayed from anthem gave anthem -> orchestra (0.96). Cost at the tested setting: picks are less
     often LWOW-linked words (29% vs 38% for the current app).

   *Plan:*
   1. **Tuning experiment first** (offline, extend `experiment_offsets2.py`): sweep the weight between move match and
      the model's judgement (now 3.0) and the number of candidates; pick the setting that keeps move match high
      (~0.7) while bringing the LWOW-linked rate back towards ~38%. Also check multi-step motifs (3-4 notes), not
      just single steps.
   2. **Ship the directions:** compute the 5 direction vectors in `pt1-system-one` (new tool, e.g.
      `tools/export_directions.py`), add `word_directions.bin/.json` to the bundle (each playable word's position
      on the 5 directions: 6,132 x 5 numbers), and credit them in the model card (derived from Claude ratings +
      Numberbatch: CC BY-SA 4.0 like the vectors).
   3. **Engine (`src/engine/`):** record every step as (interval, 5-d move). Detect a repeated motif: the last 2+
      intervals match an earlier stretch of the melody, in any key. For keys that continue a remembered motif, aim
      at the remembered move: candidates = neighbours at the step's distance band whose move best matches, the model
      picks the most sensible (weight from step 1). Other keys keep Melody mode's behaviour, but with direction
      taken from the learned directions instead of the single brightness rating. Fallback to the normal step when
      no candidate matches well.
   4. **Map view (outside the keyboard):** the word path drawn on two named axes from the directions (e.g.
      dark <-> bright, calm <-> energetic), the same axes for every player, so a repeated shape visibly repeats;
      repeated motifs drawn in matching colours, the melody's shape alongside. Ask the user where it goes on the
      page before building it.
   5. **Explain it:** the "how it works" story gets an echo line ("You repeated your opening motif from D4, so it
      repeated the same moves: ..."), in plain words.
   6. **Tests:** unit tests for motif matching (incl. transposition) and move matching; a Playwright agent test that
      plays a motif and its transposition and checks move match above a threshold. Report the number: it's the
      measurable version of the thesis, for the write-up.
   7. **Tune by ear with the user.**
2. **Hosting** (needs the user present for accounts). Decided shape: app on **Cloudflare Pages** (own domain, free, no
   bandwidth limits), model bundle on **Hugging Face Hub** (free, versioned, CORS ready) with `model_card.md` as its
   page. Point the app at it with `VITE_MODEL_BASE`. First visit downloads ~31 MB raw (~25 MB compressed).
   **Hugging Face checklist:** user logs in once (`hf auth login`, their token -- never paste it into the chat);
   create the repo `<user>/<model-name>`; upload `export/pt1-v5/*`, `LICENSE`, and `model_card.md` as `README.md`
   (fill in the name); optionally the fp32 `runs/minilm_v5_s0/onnx/model.onnx` (91 MB); never upload
   `data/props.npy` or anything else derived from the Warriner norms. Point the app at a pinned revision:
   `VITE_MODEL_BASE=https://huggingface.co/<user>/<repo>/resolve/<commit>/`.
3. **Name the model** (left open on purpose). It becomes the HF repo name and the model card title (currently a
   placeholder). Ideas: **Osgood** (Charles Osgood, *The Measurement of Meaning*, 1957: words placed in a "semantic
   space" along good-bad / strong-weak / active-passive directions -- close to the 5 named directions above),
   **Brier** (Glenn Brier, 1950, the Brier score: names the model's calibrated, honest confidence; add the Brier score
   to the evals if chosen), **Saussure** ("in language there are only differences"), **Firth** ("you shall know a
   word by the company it keeps"), Köhler / Maluma (bouba-kiki), Semitone. Check HF and GitHub for clashes.
4. **Phone check**: layout and think-ahead speed on a phone.
5. **Performance quick wins** (if the phone check calls for it): ONNX Runtime transformer graph fusion; multi-threaded
   WebAssembly (needs COOP/COEP headers -- fine on the app's own Cloudflare site, a `_headers` file); trimming the
   word-piece table to the pieces the app uses (model ~23 -> ~12-14 MB, estimate). Measure each with Playwright.
6. **Coherence** (optional): v5 traded chain coherence (89% -> 82%) for better next-word picks. If drifting chains
   bother the user, add near-miss coherence questions in `pt1-system-one/make_questions.py` and retrain (~2 h local).
7. **Show the work**: before making the repos public, check the Satoshi font licence (the font file is in this repo)
   and Anthropic's terms for the Claude ratings (in the model repo), and choose a code licence. Then the model card on
   HF, public repos, and the blog write-up linking the app to the "geometry of directions" argument.

## Things to know

- **Licences** (model card + `pt1-system-one/LICENSE`): model, temperatures and ratings CC BY-NC 4.0 (training used
  the non-commercial Warriner norms); word vectors CC BY-SA 4.0 (ConceptNet Numberbatch share-alike); tokenizer
  Apache 2.0. Credits: Warriner et al. 2013 and Brysbaert et al. 2014 (training only, not redistributed), LWOW
  (LLM-generated free associations, CC BY 4.0), ConceptNet Numberbatch, GloVe (training data only), wordfreq,
  all-MiniLM-L6-v2, word ratings generated with Claude, Satoshi font.
- **Associations are LLM-generated** (LWOW's Claude Haiku and Mistral sets), not human: say "linked in the
  association data", never "words people associate".
- **API spend so far ~$20** (Claude Opus 5.5 labelling via the Batch API; the Console's Usage page is
  authoritative). The key is `ANTHROPIC_API_KEY` in the user's shell; the user confirmed it's the right account.
  Long LLM requests must be streamed (non-streaming ones were dropped mid-request on this network).
- Ask before spending money or starting runs over ~1 hour; the user often steps away, so long runs go in the
  background with `caffeinate -i`.
- Speak plainly in the UI and in explanations: the user found jargon (semitones, similarity bands, log-probabilities)
  confusing; tone, left/right, near/far work.

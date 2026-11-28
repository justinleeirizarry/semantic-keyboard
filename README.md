# Semantic Keyboard

A browser instrument inspired by the Casio PT-1 whose keys play **words instead of notes**. Each key press picks a
word that continues the chain played so far, and low keys say deeper, darker words than high keys. Everything runs
in the player's browser: no server, no API calls.

The model and data come from [pt1-system-one](https://github.com/justinleeirizarry/pt1-system-one): a 23 MB "System One" model (MiniLM, int8 ONNX)
that scores options for a question in one pass, plus per-word ratings and word vectors.

## How a key press works

Two key mappings (toggle under the title):

**Relational (default): the melody's shape steers the words.** The interval from the previous key sets the step.
Its size picks a band of similarity to the last word -- repeat or step (<= 2 semitones) = close association
(0.30-0.55), 3-6 semitones = related idea (0.18-0.30), 7+ = distant leap (0.08-0.18); bands calibrated on real
associations (`pt1-system-one/tools/calibrate_bands.py`); nothing above 0.55, the synonym zone. Its direction pulls
pitch and brightness up or down. Measured by an agent playing patterns (`tests/e2e/relational.pw.ts`): repeated notes
stay close (similarity ~0.42), octave leaps jump (~0.13), rising scales lift every step, and synonym-zone picks drop
from 29-71% (absolute mode) to 0%.

**Absolute: low keys, low words.** Each key wants a fixed pitch (C4 low ... E6 high); candidates are the last word's
32 nearest neighbours.

In both: the model answers "Which word should the next key play?" over the candidates (relational mode compares
candidates within each band, so leaps aren't penalised for being far), and the tone slider tilts dark <-> bright, the
mode slider sets how adventurous the pick is. A Web Worker thinks ahead after every note, so a press just looks up a
ready answer (~0.4-0.5 s of thinking per note); until the model has loaded, or if you play faster, keys use an
instant similarity-based pick. "How it works" shows, for the last press, the step, the candidates, the model's view
and the final score.

## Run

```
pnpm install
mkdir -p public/model && cp ../pt1-system-one/export/pt1-v5/* public/model/   # the model bundle (not in git)
pnpm dev
```

`VITE_MODEL_BASE` points the app at a hosted bundle instead (e.g. a Hugging Face repo URL).

## Tests

```
npx vitest run           # tokenizer and model parity with the Python reference
npx playwright test      # plays the real app in Chromium via the window.__pt1 debug hook
PT1_URL=https://semantic-keyboard.pt1-lab.workers.dev npx playwright test   # the same, against a deployed copy
```

## Deploy

```
pnpm run deploy          # type-checks, builds and deploys the Worker to Cloudflare
```

Use `pnpm run deploy`: plain `pnpm deploy` is a built-in pnpm command and fails here.

## Layout

| path | what |
|---|---|
| `src/engine/tokenizer.ts` | BERT WordPiece tokenizer, matching Hugging Face `tokenizers` exactly |
| `src/engine/scorer.ts` | asks the model a question, returns calibrated probabilities |
| `src/engine/lexicon.ts` | word ratings and vectors, nearest neighbours |
| `src/engine/brain.ts` | candidates, per-key choice and scoring, coherence spread |
| `src/engine/echo.ts` | echoes: a repeated motif replays the earlier moves |
| `src/engine/engine.worker.ts` | loads everything and thinks ahead off the main thread |
| `src/engine/audio.ts` | the keyboard's reed voice |
| `src/session/` | one performance: the word chain, key presses waiting for words, undo, Select (`session.ts`), and the React hooks around it (Memory / One Key, the demo) |
| `src/hooks/` | layout measuring and passing notices |
| `src/components/` | the PT-1 drawing (CSS), the stage, charts, history and the "What?" panel |
| `src/lib/` | shared wording, note names, label placement, motion classes |
| `space/` | the Hugging Face Space "Ask about words", built with `pnpm space:build` |

Live at [semantic-keyboard.justinleeirizarry.com](https://semantic-keyboard.justinleeirizarry.com).

The PT-1 drawing (`src/components/keyboard.css`) is by [Sarah Fossheim](https://fossheim.io/), from their
[CSS PT-1 on CodePen](https://codepen.io/fossheim/pen/VweaNYW), adapted here to play.

Model credits: see the pt1-system-one model card (Warriner et al., LWOW, GloVe, ConceptNet Numberbatch, wordfreq,
all-MiniLM-L6-v2, ratings generated with Claude). Fonts: Satoshi (Indian Type Foundry) on the live site, not in
this repo -- put `Satoshi-Variable.ttf` in `public/fonts/` to use it, otherwise the page falls back to system fonts;
Montserrat (OFL) for the keyboard's lettering.

Licence: MIT for the code (`LICENSE`); the model files on Hugging Face carry their own licences.

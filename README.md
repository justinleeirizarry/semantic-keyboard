# PT-1 Semantic Keyboard

A browser instrument modelled on the Casio PT-1 whose keys play **words instead of notes**. Each key press picks a
word that continues the chain played so far, and low keys say deeper, darker words than high keys. Everything runs
in the player's browser: no server, no API calls.

The model and data come from [pt1-system-one](../pt1-system-one): a 23 MB "System One" model (MiniLM, int8 ONNX)
that scores options for a question in one pass, plus per-word ratings and word vectors.

## How a key press works

1. **Candidates:** the last word's 48 nearest neighbours among 6,132 playable words (ConceptNet Numberbatch vectors),
   minus recent words and words sharing a stem.
2. **Model:** "Which word should the next key play?" over those candidates -> a probability each.
3. **Per key:** each key re-ranks the same candidates by pitch fit (C4 low ... E6 high, from the ratings table) and
   the tone slider (dark <-> bright); the mode slider sets how adventurous the pick is.
4. **Think ahead:** a Web Worker does 1-3 right after each note, so a press just looks up a ready answer. Until the
   model has loaded, or if you play faster than it thinks (~0.5-0.7 s), keys use an instant similarity-based pick.
5. Every 4 notes, the model's coherence check plus the spread of the recent words decide whether to start a new
   phrase.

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
```

## Layout

| path | what |
|---|---|
| `src/engine/tokenizer.ts` | BERT WordPiece tokenizer, matching Hugging Face `tokenizers` exactly |
| `src/engine/scorer.ts` | asks the model a question, returns calibrated probabilities |
| `src/engine/lexicon.ts` | word ratings and vectors, nearest neighbours |
| `src/engine/brain.ts` | candidates, per-key choice, coherence spread |
| `src/engine/engine.worker.ts` | loads everything and thinks ahead off the main thread |
| `src/components/` | the PT-1 drawing (CSS), displays, history |

Credits: see the pt1-system-one model card (Warriner et al., LWOW, GloVe, ConceptNet Numberbatch, wordfreq,
all-MiniLM-L6-v2, ratings generated with Claude). Font: Satoshi (Indian Type Foundry).

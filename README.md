# Semantic Keyboard

A keyboard in your browser whose keys play **words instead of notes**. Each key picks a word that follows on from the
ones before it, and low keys pick deeper, darker words than high keys. A small language model makes the choice, and
it runs entirely in your browser: nothing is sent anywhere.

**Play it at [semantic-keyboard.justinleeirizarry.com](https://semantic-keyboard.justinleeirizarry.com).**

![Semantic Keyboard](public/og-image.png)

The model is trained in [pt1-system-one](https://github.com/justinleeirizarry/pt1-system-one) and published on
Hugging Face as [Toney Soprano](https://huggingface.co/actuallywolverine/toney-soprano).

## How a key press works

There are two ways to play:

**Melody (the default): the shape of your tune steers the words.** A small step from the last key (two semitones or
less) gives a closely related word, a medium step a loosely related one, and a big leap something far away. Going up
makes words brighter; going down makes them darker. It never picks near-synonyms.

**Pitch: low keys, low words.** Each key wants words of a fixed pitch, from dark at the bottom to bright at the top.

Either way, the model is asked "Which word should the next key play?" about a shortlist of candidates. The tone slider
leans the choice darker or brighter, and the mode slider sets how adventurous it is. The model thinks ahead after
every note, so a key press usually gets its word instantly. The "What?" panel shows how the last word was chosen.

## Run it locally

```
pnpm install
pnpm model:download      # fetches the model files from Hugging Face into public/model/
pnpm dev
```

The model files aren't in this repo. `pnpm model:download` pulls them from
[Hugging Face](https://huggingface.co/actuallywolverine/toney-soprano/tree/main) into `public/model/`, or you can set
`VITE_MODEL_BASE` to a URL that serves them.

## Tests

```
npx vitest run           # the tokenizer and model match the Python reference
npx playwright test      # plays the real app in Chromium
```

Set `PT1_URL` to run the Playwright tests against a deployed copy.

## Deploy

```
pnpm run deploy          # type-checks, builds and deploys to Cloudflare
```

(`pnpm deploy` without `run` is a different, built-in pnpm command.)

## Where things are

| path | what |
|---|---|
| `src/engine/` | the model, tokenizer, word data, choosing words, and the keyboard's sound |
| `src/session/` | one performance: the words played so far, undo, Select, Memory, One Key and the demo |
| `src/components/` | the keyboard drawing, the page, charts, history and the "What?" panel |
| `src/hooks/`, `src/lib/` | layout and shared helpers |
| `space/` | the Hugging Face Space [Ask about words](https://huggingface.co/spaces/actuallywolverine/ask-about-words) (`pnpm space:build`) |

## Credits

- **Keyboard drawing:** [Sarah Fossheim](https://fossheim.io/), from their
  [CSS PT-1 on CodePen](https://codepen.io/fossheim/pen/VweaNYW), adapted here so it can be played.
- **Inspiration:** the Casio PT-1.
- **Model and data:** see the [model card](https://huggingface.co/actuallywolverine/toney-soprano) for sources.
- **Fonts:** Montserrat (SIL OFL) for the keyboard's lettering. The live site also uses Satoshi, which isn't
  included here because of its licence; without it the page uses your system font.

## Licence

The code is MIT (`LICENSE`). The model files on Hugging Face have their own licences, listed on the model card.

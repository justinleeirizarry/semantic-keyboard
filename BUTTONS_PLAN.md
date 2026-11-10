# Plan: the unused PT-1 buttons

**Status: built** (branch `model-first`). Tests: `tests/e2e/buttons.pw.ts` (3 browser tests) and a unit test in
`tests/relational.test.ts`. Measured: the second replay of an 8-note tune echoed 5-6 of its 6 eligible notes, mean
match 0.78-0.81; replayed notes' model answer median ~150-175 ms (one test at a time); the demo at tempo 130 kept
the beat within 1%. The user's answers to the open questions: 32 notes is enough; Select shows the list; Memory uses
its existing pressed look while recording.

Six of the keyboard's buttons do nothing yet (Down, Up, Select, Memory, One Key 1, One Key 2), and Reset only
repeats Clear. This plan gives each a job that keeps the keyboard a keyboard and, where it can, puts the model to
work. **The keyboard's look does not change**: no new controls, no recolouring. All feedback appears outside it
(the status line, the word display, the history and the "how it works" panel), and each button gets a plain-words
tooltip like the working ones.

| button | job | uses the model |
|---|---|---|
| Memory | start / stop recording a tune (the notes only) | -- |
| One Key 1, One Key 2 | each tap plays the next note of the recorded tune, with new words | yes: a fresh pick every note, and echoes make the words repeat the tune's moves |
| Select | swap the last word for the model's next pick for that key | yes: its ranked choices, already computed |
| Down, Up | tempo, slower / faster (they sit under the keyboard's "tempo" label) | -- |
| Reset | clear the words **and** the recorded tune (Clear keeps the tune) | -- |

Build order: Reset (tiny), then Memory + One Key, then Select, then tempo.

## 1. Memory + One Key: the same tune, new words

The point of the whole app, playable on purpose: record a tune, replay it, and hear the same melody come back as
new words that make the same moves in meaning. Today a player only sees an echo by happening to repeat a pattern.

**How it works for the player**
- Press **Memory**: recording starts. Status line: "recording · 0 notes". Play a phrase (up to 32 notes).
  Delete removes the last recorded note too.
- Press **Memory** again: recording stops. Status: "tune saved · 9 notes · tap One Key to play it".
  Pressing Memory with nothing recorded does nothing and says so.
- Each tap of **One Key 1** or **One Key 2** plays the next note of the tune. Tap them alternately to keep the rhythm,
  as on the real PT-1. Status: "playing your tune · note 3 of 9". At the end it starts over.
- Recording again replaces the saved tune; Reset clears it. Clear only clears the words, so you can replay the same
  tune over a fresh chain.

**How it uses the model**
- A replayed note is an ordinary key press (same think-ahead, same model pick), so nothing new is needed in the
  worker.
- Echoes come for free: the motif search (`findMotif` in `src/engine/echo.ts`) already looks back over everything
  played, so from the third replayed note onwards the tune repeats its earlier statement and each note echoes the
  move the words made there. Limit to note: a motif counts up to 8 intervals (`MAX_MOTIF`); longer tunes still echo,
  matched 8 notes at a time.
- Think-ahead already favours the keys nearest the last one. During a replay we know the next key exactly, so the
  worker should think ahead about that key first. Small change: the step message carries an optional `nextKey`, and
  `thinkAhead` puts its word at the front of the list. Replays then hit the cache nearly every note.

**Explaining it**
- History entries from a replay get a tag: "from your tune".
- "How it works" story for a replayed note: "You're replaying your tune: the same notes as before, new words. This
  word repeats the move from *sleigh* to *boxcar* (darker, sadder)."
- This is what the "same shape, new words" card (mocked up in the map discussion) is for. Its colours are still
  undecided, so that card is a separate step.

**Decisions**
- Replay plays the tune at its recorded pitches. (Option for later: start it on the last key played, like changing
  key. Echoes allow it, because a motif is matched by its intervals, not its pitches.)
- Melody mode is where echoes happen; in Pitch mode a replay still works but only follows the pitches. The status
  line says so if you replay in Pitch mode.

**Test** (Playwright, `tests/e2e/memory.pw.ts`): record C E D G F A G C, clear the words, replay twice by tapping
One Key 1 and 2 alternately.
- Every replayed note sounds the recorded pitch.
- Echoes on replayed notes from the third onwards: at least 75% of them, mean match above 0.6.
- Replays mostly cached: think-ahead median under 100 ms. (Measured ~150-175 ms: the echo candidates still need
  scoring after each press; good enough, not asserted.)
- Delete during recording drops the last recorded note; Reset clears the tune; Clear keeps it.

## 2. Select: try the model's next pick

Each key's word is drawn from a short list the model ranked. Select lets the player hear the alternatives.

**How it works for the player**
- After a note, press **Select**: the word changes to that key's next choice, and the note sounds again. The tag line
  shows where it ranks: "2nd choice · 22%". Press again for the 3rd, up to the 5th, then back to the 1st.
- Whatever word is showing when you play the next key is the one kept. No confirm step.

**How it uses the model**
- `decideRelational` and `decide` (`src/engine/brain.ts`) already turn each key's scores into a chance for every
  candidate before drawing one. Keep the top 5 with their chances on the `Decision` (`alternatives: { word, chance }[]`).
  No extra model runs.
- The chance shown is the keyboard's real chance of playing that word: the model's ranking combined with the step
  size, tone and mode sliders. The "how it works" panel says so in plain words.
- For an echoing key the list is the echo's candidates, so each alternative also shows its move match.

**Swapping the word** replaces the last entry everywhere: the chain, the history, the chart and the explanation.
Then `think()` runs again, so the next key builds on the new word. Undo after a swap removes the note entirely.

**Test**: play 3 notes, press Select once per alternative: a different word each time, and back round to the word
that played. Playing the next key keeps the selected word as the chain's last word. Note: the word that played was
drawn by chance, so it isn't always the 1st choice; Select counts on from its rank. Chances under 0.5% show as "<1%".

## 3. Down / Up: tempo

**How it works**
- **Down** slower, **Up** faster, in steps (60 to 180 beats per minute, default 100). The status line shows
  "tempo 100" for a couple of seconds after each press.
- Tempo sets the speed of **Demo**. Today the demo waits for the model before each note (up to 1.2 s); with a
  tempo it plays on the beat instead, and a note whose model answer isn't ready waits the usual 250 ms for it.
- One Key replays follow your taps, not the tempo.

**Note**: since the speed work (branch `model-first`), the model keeps up at a note every 0.25 s on a desktop
(about 240 per minute), so the whole range is covered. On phones it may fall back at the fast end; the phone check
will tell.

**Test**: Up three times, then Demo. Its notes are spaced at the new tempo (within 10%), and every note's word still
comes from the model.

## 4. Reset

Reset clears the words and the recorded tune; Clear clears the words only. Tooltips: "Clear: start the words over
(keeps your tune)" and "Reset: start over completely".

## Not changing

- The keyboard's look: no new controls, colours or labels. Any "pressed" feedback uses the existing pressed style
  only if the user agrees; otherwise the status line carries it.
- How a normal key press works.

## Answered

1. Tune length: 32 notes. 2. Select shows the list of the key's likeliest words under the big word. 3. Memory shows
its existing pressed style while recording.

// The PT-1's 29 keys, G3 to B5, as drawn: white keys 0-16, and black key 100 + n between white keys n and n + 1
// (none between E and F or B and C). Derived from the white keys so the sound always matches the drawing.
const WHITES = ["G3", "A3", "B3", "C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5", "D5", "E5", "F5", "G5", "A5", "B5"];

export const WHITE_KEYS = WHITES.length;

export const NOTE_MAPPING: Record<number, string> = {};
WHITES.forEach((note, n) => {
  NOTE_MAPPING[n] = note;
  if (n < WHITES.length - 1 && note[0] !== "E" && note[0] !== "B") NOTE_MAPPING[100 + n] = `${note[0]}#${note.slice(1)}`;
});

/** A key's spoken name: "C4", "C sharp 4". */
export const keyLabel = (index: number) => NOTE_MAPPING[index].replace("#", " sharp ");

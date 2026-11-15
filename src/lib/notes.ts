export const NOTE_MAPPING: { [key: number]: string } = {
  // White keys (17 keys)
  0: "C4",
  1: "D4",
  2: "E4",
  3: "F4",
  4: "G4",
  5: "A4",
  6: "B4",
  7: "C5",
  8: "D5",
  9: "E5",
  10: "F5",
  11: "G5",
  12: "A5",
  13: "B5",
  14: "C6",
  15: "D6",
  16: "E6",

  // Black keys (13 keys)
  100: "C#4",
  101: "D#4",
  103: "F#4",
  104: "G#4",
  105: "A#4",
  106: "C#5",
  107: "D#5",
  108: "F#5",
  109: "G#5",
  110: "A#5",
  111: "C#6",
  112: "D#6",
  113: "F#6",
} as const;

/** A key's spoken name: "C4", "C sharp 4". */
export const keyLabel = (index: number) => NOTE_MAPPING[index].replace("#", " sharp ");

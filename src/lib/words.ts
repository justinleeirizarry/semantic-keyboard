// Small pieces of wording shared by the history, the stage and the "What?" panel.

/** 1st, 2nd, 3rd, 4th... (up to 20: enough for the word lists here). */
export const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

/** Where a key sits on the keyboard, from its register (1 = lowest .. 9 = highest). */
export const keyPlace = (register: number) =>
  register < 2.5 ? "far left" : register < 4.5 ? "left side" : register < 5.5 ? "middle" : register < 7.5 ? "right side" : "far right";

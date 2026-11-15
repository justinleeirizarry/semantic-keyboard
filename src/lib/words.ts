// Shared wording helpers.

/** 1st, 2nd, 3rd... (valid up to 20). */
export const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

/** Register 1 (lowest) .. 9 (highest) as words. */
export const keyPlace = (register: number) =>
  register < 2.5 ? "far left" : register < 4.5 ? "left side" : register < 5.5 ? "middle" : register < 7.5 ? "right side" : "far right";

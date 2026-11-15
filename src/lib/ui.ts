// Shared motion: one easing curve for every transition, and the small press-in on buttons.
export const EASE = "ease-[cubic-bezier(0.23,1,0.32,1)]";
export const PRESS = `transition-[transform,background-color,color,border-color] duration-150 ${EASE} active:scale-[0.97]`;

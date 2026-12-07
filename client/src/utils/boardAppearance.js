export const PAPER_COLORS = { white: "#ffffff", black: "#121317" };
export const BOARD_FONTS = {
  sans: '"DM Sans", Arial, sans-serif',
  hand: '"Caveat", cursive',
  mono: '"IBM Plex Mono", monospace',
};

export function inkColor(color, paper) {
  return color && color !== "auto" ? color : paper === PAPER_COLORS.black ? "#f3f4fa" : "#222333";
}

export function gridStep(scale) {
  const base = 24;
  return base * 2 ** Math.ceil(Math.log2(16 / (base * scale)));
}

/** The terminal's copy of packages/design-tokens/tokens.css: change a value in both, in one commit. */
export const theme = {
  text: "#f0f0f0",
  text2: "#b0b0b0",
  dim: "#808080",
  line: "#232323",
  accent: "#4da3ff",
  android: "#3ddc84",
  success: "#2fc7c7",
  warning: "#e6c35a",
  danger: "#ff5d5d",
} as const;

/** Ink only when a person is watching; pipes and CI get the plain report. */
export const interactive = () => Boolean(process.stdout.isTTY) && !process.env.CI;

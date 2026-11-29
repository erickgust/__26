export const GLYPHS = "abcdefghijklmnopqrstuvwxyz.,:;=<>(){}[]_";
export const FONT_SIZE = 12;
export const LINE_HEIGHT = 14;

export const randomGlyph = () =>
  GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

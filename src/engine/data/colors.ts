export type PlayerColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple';

export const PLAYER_COLORS: readonly PlayerColor[] = ['orange', 'blue', 'green', 'purple', 'red', 'yellow'];

/** Vibrant shades readable on dark navy. */
export const COLOR_HEX: Record<PlayerColor, string> = {
  red: '#ff4f5e',
  orange: '#ff8a1f',
  yellow: '#ffd43b',
  green: '#3ddc84',
  blue: '#3fa9ff',
  purple: '#b67dff',
};

export const COLOR_LABEL: Record<PlayerColor, string> = {
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
};

export const NEUTRAL_HEX = '#8b95a7';

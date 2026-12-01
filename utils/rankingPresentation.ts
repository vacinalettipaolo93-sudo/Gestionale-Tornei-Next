export const OPPONENT_BAND_STYLES = {
  low: {
    legend: 'bg-yellow-500/60',
    row: 'bg-yellow-500/30 border-l-4 border-yellow-400',
  },
  medium: {
    legend: 'bg-orange-500/60',
    row: 'bg-orange-500/30 border-l-4 border-orange-400',
  },
  high: {
    legend: 'bg-purple-500/60',
    row: 'bg-purple-500/30 border-l-4 border-purple-400',
  },
} as const;

export const getOpponentBandRowClass = (band: keyof typeof OPPONENT_BAND_STYLES) =>
  OPPONENT_BAND_STYLES[band].row;

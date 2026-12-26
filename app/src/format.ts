export function metresAsKilometres(metres: number): string {
  return (metres / 1000).toFixed(1);
}

export function metresAsMetres(metres: number): string {
  return metres.toFixed(0);
}

export function secondsAsHours(seconds: number): string {
  return (seconds / 3600).toFixed(1);
}

export function metresPerSecondAsKmh(mps: number): string {
  return (mps * 3.6).toFixed(1);
}
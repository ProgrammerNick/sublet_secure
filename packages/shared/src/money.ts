// Money helpers. Always integer cents internally.

export function centsToDollars(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}$${whole.toLocaleString('en-US')}.${rem.toString().padStart(2, '0')}`;
}

export function dollarsToCents(dollars: number): number {
  // Avoid floating-point drift: 19.99 * 100 === 1998.9999999999998
  return Math.round(dollars * 100);
}

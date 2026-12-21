/** Nonnegative PHP amounts; reject fractions of a centavo rather than rounding. */
export function centavos(pesos: string): number {
  if (!/^\d+(?:\.\d{1,2})?$/.test(pesos)) { throw new Error('Invalid peso amount') }
  const [whole, fraction = ''] = pesos.split('.')
  const amount = Number(whole + fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(amount)) { throw new RangeError('Amount exceeds safe range') }
  return amount
}

export function sumCentavos(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => {
    if (amount < 0 || !Number.isSafeInteger(amount) || !Number.isSafeInteger(total + amount)) {
      throw new RangeError('Invalid centavo total')
    }
    return total + amount
  }, 0)
}

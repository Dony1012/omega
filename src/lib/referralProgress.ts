export function getRewardProgress(qualifiedCount: number, target: number) {
  if (!Number.isSafeInteger(qualifiedCount) || qualifiedCount < 0
    || !Number.isSafeInteger(target) || target < 1) {
    throw new RangeError('Referral progress requires a non-negative count and positive target.')
  }
  return {
    qualifiedCount,
    target,
    percentage: Math.min(100, Math.floor((qualifiedCount / target) * 100)),
  }
}

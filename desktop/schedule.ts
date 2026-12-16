export const FIRST_CHECK = 15_000,
  CHECK_EVERY = 60 * 60 * 1000;

export function scheduleChecks(
  run: () => Promise<unknown>,
  first = FIRST_CHECK,
  every = CHECK_EVERY,
) {
  const tick = () => {
    run().catch(console.error);
  };
  const t = setTimeout(tick, first);
  const i = setInterval(tick, every);
  return () => {
    clearTimeout(t);
    clearInterval(i);
  };
}

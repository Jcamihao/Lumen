export function pause(ms: number) {
  if (ms > 0) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  return Promise.resolve();
}

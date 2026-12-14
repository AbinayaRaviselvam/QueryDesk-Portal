// Tiny in-process mutex keyed by name. Calls with the same key run one at a time.
// Enough for ONE server process. If you run several instances, use a MongoDB transaction instead (see README).
const tails = new Map();

export async function withLock(key, fn) {
  const prev = tails.get(key) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const tail = prev.then(() => gate);
  tails.set(key, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  }
}

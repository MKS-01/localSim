/**
 * Re-yields the last item when the source has been quiet for `idleMs`. Screen-change
 * sources send nothing while the picture is still, but a hardware encoder holds a frame
 * or two before output, so a still screen would never reach the viewer otherwise.
 */
export async function* repeatWhenIdle<T>(
  source: AsyncIterable<T>,
  idleMs: number,
): AsyncGenerator<T> {
  const it = source[Symbol.asyncIterator]();
  let pending = it.next();
  let last: T | undefined;
  while (true) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const idle = new Promise<"idle">((r) => {
      timer = setTimeout(() => r("idle"), idleMs);
    });
    const next = await Promise.race([pending, idle]);
    clearTimeout(timer);
    if (next === "idle") {
      if (last !== undefined) yield last;
      continue;
    }
    if (next.done) return;
    last = next.value;
    pending = it.next();
    yield last;
  }
}

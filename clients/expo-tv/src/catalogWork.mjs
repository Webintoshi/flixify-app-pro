// Each yield is a checkpoint, not a timer. Keep the synchronous path for small
// callers and run the same projection in short turns on the TV's JS thread.
export function finishCatalog(work) {
  let step;
  do { step = work.next(); } while (!step.done);
  return step.value;
}

export async function runCatalog(work, signal) {
  while (!signal?.aborted) {
    const deadline = performance.now() + 4;
    do {
      const step = work.next();
      if (step.done) return step.value;
    } while (performance.now() < deadline);
    // A resolved promise would only yield to other microtasks, starving D-pad input.
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  throw Object.assign(new Error('Katalog yüklemesi iptal edildi.'), {name: 'AbortError'});
}

export const titleOrder = new Intl.Collator('tr', {numeric: true, sensitivity: 'base'});

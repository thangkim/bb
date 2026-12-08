type Listener = (records: MutationRecord[]) => void;

const listeners = new Set<Listener>();
let observer: MutationObserver | null = null;

export function subscribeBodyMutations(listener: Listener): () => void {
  listeners.add(listener);
  if (observer === null) {
    observer = new MutationObserver((records) => {
      for (const current of [...listeners]) current(records);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      observer?.disconnect();
      observer = null;
    }
  };
}

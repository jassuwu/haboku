export function makeEmitter<M>() {
  const fns = new Map<keyof M, Set<(e: never) => void>>();
  return {
    on<K extends keyof M>(k: K, fn: (e: M[K]) => void): () => void {
      let s = fns.get(k);
      if (!s) fns.set(k, (s = new Set()));
      s.add(fn as (e: never) => void);
      return () => s.delete(fn as (e: never) => void);
    },
    emit<K extends keyof M>(k: K, e: M[K]): void {
      // Copy: a listener may well unsubscribe or tear the session down.
      for (const fn of [...(fns.get(k) ?? [])]) (fn as (e: M[K]) => void)(e);
    },
  };
}

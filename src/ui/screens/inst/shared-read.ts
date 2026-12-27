/**
 * One read shared by several loaders of a screen (phase-4 review S3-26: the pickers and the tab read the units once):
 * the first call for a context reads, the others of the same context get that read. A read that fails is not kept
 * (phase-4 review round 2 S3-R2-04), so "Try again" asks the server again instead of getting the same refusal back.
 */
export function sharedRead<C extends object, T>(read: (ctx: C) => Promise<T>): (ctx: C) => Promise<T> {
  let kept: { readonly ctx: C; readonly p: Promise<T> } | null = null;
  return ctx => {
    if (kept?.ctx === ctx) return kept.p;
    const mine = { ctx, p: read(ctx) };
    kept = mine;
    mine.p.catch(() => {
      if (kept === mine) kept = null;
    });
    return mine.p;
  };
}

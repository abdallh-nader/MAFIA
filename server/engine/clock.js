// Injectable clock so tests can drive time deterministically. The server is the only authority for time.
let fn = () => Date.now();
export const now = () => fn();
export const setClock = (f) => { fn = f || (() => Date.now()); };

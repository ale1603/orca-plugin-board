// This page's id for its description saves (`board.description.set`). It is new on every load of
// the page, so the worker never ignores a reloaded page's saves because of an earlier page's count.
export const session = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
  byte.toString(16).padStart(2, '0')
).join('')

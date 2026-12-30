import type request from "supertest";

/** Sends `send()`; when the server asks to confirm what a correction does to others, sends it again with the hash. */
export async function confirmed(send: (confirm?: string) => request.Test | Promise<request.Response>): Promise<request.Response> {
  const first = await send();
  return first.status === 409 && first.body.code === "confirmation_required" ? send(first.body.confirm as string) : first;
}

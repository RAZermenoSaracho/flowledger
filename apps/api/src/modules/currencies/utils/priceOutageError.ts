import { HttpError } from "../../../utils/httpError.js";

/** A crypto price is outdated or could not be loaded. Unlike a coin with no price at all, a later retry can succeed. */
export class PriceOutageError extends HttpError {
  constructor(code: string) {
    super(502, `The current price of ${code} is unavailable. Try again later.`);
  }
}

/** No price is published for a coin (it is not traded), so retrying does not help. */
export class UnpublishedPriceError extends HttpError {
  constructor(code: string) {
    super(502, `Exchange rate is unavailable for ${code}: no current price is published for it`);
  }
}

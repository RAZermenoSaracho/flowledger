import { HttpError } from "../../../utils/httpError.js";

/** A crypto price is outdated, could not be loaded or is not published, so nothing may be stored or suggested with it. */
export class PriceUnavailableError extends HttpError {
  constructor(code: string) {
    super(502, `Price unavailable for ${code}`);
  }
}

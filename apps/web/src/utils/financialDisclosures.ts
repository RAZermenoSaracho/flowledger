import type { FinancialOverviewDisclosure } from "@flowledger/shared";

/** User-facing text for each caveat of the financial overview. */
export const DISCLOSURE_TEXT: Record<FinancialOverviewDisclosure, string> = {
  archived_balance_excluded: "An archived account with a balance is excluded from net worth.",
  rates_missing: "Some items have no price or exchange rate and are excluded.",
  past_month_current_rates: "Last month's amounts in other currencies are converted at current rates.",
  investment_recorded_balance: "Investment and crypto accounts without holdings count at recorded balance, not market value.",
  negative_account_cash: "An investment or crypto account has negative cash, which lowers net worth. Check for a missing deposit or a wrong initial balance.",
  investment_without_holdings: "Investment and crypto accounts without holdings count as zero until you add holdings.",
  crypto_usdt_as_usd: "Crypto prices are Binance USDT quotes, converted as USDT = USD.",
  stale_prices: "Includes a price that is not current: the last one received is used.",
  synced_balances: "Synced account balances come from recorded transactions and may differ from the bank.",
  deleted_account_currency_unknown:
    "Some amounts came from a deleted account whose currency was not kept: they are converted from the original amount at current rates."
};

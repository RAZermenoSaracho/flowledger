import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useFormDraft } from "../../../hooks/useFormDraft";
import * as accountsClient from "../../../services/accounts.client";
import { getFieldError } from "../../../services/api.client";
import type { Holding } from "@flowledger/shared";
import type { Account, HoldingsChangeSet } from "../../../types/accounts.types";
import type { AccountDraft } from "../types/accounts.types";
import { accountHoldingsKey } from "./useAccountHoldings";
import { creditCardBody, creditCardFields } from "../utils/creditCardDraft";
import { validateAccountDraft } from "../utils/accountValidation";
import {
  buildHoldingsChangeSet,
  duplicateHoldingRowIndex,
  holdingsToDrafts
} from "../utils/holdingsDraft";

function text(value: string | number | null | undefined) {
  return value == null ? "" : String(value);
}

/** What `useAccountForm` needs to edit an account's holdings in its draft: the saved holdings and a `save` for one change set. */
export type AccountHoldingsBinding = {
  saved: Holding[];
  save: (changes: HoldingsChangeSet) => Promise<unknown>;
};

/**
 * Account adapter over `useFormDraft`. For an existing account, `initial` comes from the account (`null` while it
 * loads) and `save` sends one `PUT /accounts/:id` with the changed fields only (blank identifier becomes `null`; the
 * cycle fields are always sent together; `acceptsCrypto` only for investment accounts). With `newAccount`, the draft starts empty in `newAccount.currency` and `save`
 * sends one `POST /accounts` (card fields only for credit cards), then calls `onCreated`. Both invalidate `accounts`
 * and `transactions`. With `holdings`, the draft also carries the holdings rows; `save` sends the account `PUT` only
 * when an account field changed, then one holdings `PATCH` when the rows changed (a failed `PATCH` rejects, a duplicate-holding conflict on the `code` field of the row that adds it, so the draft
 * keeps the rows and the error shows). Stored values are coerced to strings, so a numeric API value never reaches a text input.
 */
export function useAccountForm(
  account: Account | null,
  newAccount?: { currency: string; onCreated: (account: Account) => void },
  holdings?: AccountHoldingsBinding
) {
  const queryClient = useQueryClient();
  const newCurrency = newAccount?.currency;
  const savedHoldings = holdings?.saved;
  const holdingsRows = useMemo(
    () => holdingsToDrafts(savedHoldings ?? []),
    [savedHoldings]
  );

  const initial = useMemo<AccountDraft | null>(() => {
    if (newCurrency) {
      return {
        name: "",
        type: "checking",
        identifier: "",
        currency: newCurrency,
        initialBalance: "0",
        acceptsCrypto: false,
        creditLimit: "",
        statementClosingDay: "",
        paymentDueRule: "",
        paymentDueValue: "",
        billingTimeZone: "",
        annualInterestRate: "",
        goalAmount: "",
        goalDate: "",
        holdings: []
      };
    }
    return (
      account && {
        name: account.name,
        type: account.type,
        identifier: account.identifier ?? "",
        currency: account.currency,
        initialBalance: text(account.initialBalance) || "0",
        acceptsCrypto: account.acceptsCrypto ?? false,
        creditLimit: text(account.creditLimit),
        statementClosingDay: text(account.statementClosingDay),
        paymentDueRule: account.paymentDueRule ?? "",
        paymentDueValue: text(account.paymentDueValue),
        billingTimeZone: account.billingTimeZone ?? "",
        annualInterestRate: text(account.annualInterestRate),
        goalAmount: text(account.goalAmount),
        goalDate: account.goalDate?.slice(0, 10) ?? "",
        holdings: holdingsRows
      }
    );
  }, [account, newCurrency, holdingsRows]);

  return useFormDraft<AccountDraft>({
    initial,
    validate: (values) => validateAccountDraft(values, account),
    save: async (values, changedKeys, touched) => {
      if (newAccount) {
        const { account: created } = await accountsClient.createAccount({
          name: values.name.trim(),
          type: values.type,
          identifier: values.identifier.trim() || null,
          currency: values.currency,
          initialBalance: values.initialBalance.trim() || "0",
          ...(values.type === "credit_card" ? creditCardFields(values) : {}),
          ...(values.type === "investment" ? { acceptsCrypto: values.acceptsCrypto } : {})
        });
        await queryClient.invalidateQueries({ queryKey: ["accounts"] });
        await queryClient.invalidateQueries({ queryKey: ["transactions"] });
        newAccount.onCreated(created);
        return;
      }
      if (!account) return;
      const accountKeys = changedKeys.filter((key) => key !== "holdings");
      // Removed cash of the new currency goes with the account update: saved apart, either half would be refused or stranded.
      const removedWithCurrency =
        holdings && accountKeys.includes("currency") && changedKeys.includes("holdings")
          ? holdings.saved
              .filter((holding) => holding.kind === "fiat" && holding.code === values.currency)
              .filter((holding) => !values.holdings.some((row) => row.id === holding.id))
              .map((holding) => holding.id)
          : [];
      if (accountKeys.length > 0) {
        const body: Parameters<typeof accountsClient.updateAccount>[1] = {};
        for (const key of accountKeys) {
          if (key === "identifier")
            body.identifier = values.identifier.trim() || null;
          else if (key === "initialBalance")
            body.initialBalance = values.initialBalance;
          else if (key === "name") body.name = values.name.trim();
          else if (key === "type") body.type = values.type;
          else if (key === "currency") body.currency = values.currency;
          else if (key === "goalAmount" && values.type !== "credit_card")
            body.goalAmount = values.goalAmount.trim() || null;
          else if (key === "goalDate" && values.type !== "credit_card")
            body.goalDate = values.goalDate || null;
        }
        // A currency change removes the goal unless an amount comes with it, so a retyped one is sent even if unchanged.
        if (body.currency && touched.has("goalAmount") && values.type !== "credit_card")
          body.goalAmount = values.goalAmount.trim() || null;
        if (values.type === "credit_card") {
          Object.assign(body, creditCardBody(values, accountKeys));
        }
        // Sent with every change to investment: the server would otherwise turn it on for a former crypto account.
        if (values.type === "investment" && (accountKeys.includes("acceptsCrypto") || accountKeys.includes("type")))
          body.acceptsCrypto = values.acceptsCrypto;
        if (removedWithCurrency.length > 0) body.removeHoldingIds = removedWithCurrency;
        try {
          await accountsClient.updateAccount(account.id, body);
        } catch (error) {
          if (getFieldError(error)?.field === "acceptsCrypto") {
            throw Object.assign(error as Error, { field: "acceptsCrypto" });
          }
          throw error;
        }
        await queryClient.invalidateQueries({ queryKey: ["accounts"] });
        await queryClient.invalidateQueries({ queryKey: ["transactions"] });
        if (removedWithCurrency.length > 0) {
          await queryClient.invalidateQueries({ queryKey: accountHoldingsKey(account.id) });
          await queryClient.invalidateQueries({ queryKey: ["financial-overview"] });
        }
      }
      if (holdings && changedKeys.includes("holdings")) {
        const changes = buildHoldingsChangeSet(
          values.holdings,
          holdings.saved.filter((holding) => !removedWithCurrency.includes(holding.id))
        );
        // The server refuses an empty change set, which is what is left when the account update took the only removal.
        if (removedWithCurrency.length > 0 && changes.upsert.length + changes.remove.length === 0) return;
        try {
          await holdings.save(changes);
        } catch (error) {
          const identity = (error as { duplicateHolding?: Parameters<typeof duplicateHoldingRowIndex>[1] })
            .duplicateHolding;
          const index = identity ? duplicateHoldingRowIndex(values.holdings, identity) : -1;
          if (index >= 0) {
            throw Object.assign(new Error((error as Error).message), { field: `holdings.${index}.code` });
          }
          throw error;
        }
      }
    }
  });
}

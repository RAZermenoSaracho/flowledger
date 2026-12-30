import type { ShareConsequence } from "@flowledger/shared";
import { formatMoney } from "../utils/currency";
import { compare, subtract } from "../utils/money";

/** What a correction does to each other person: new share, what becomes owed back and pending payment requests. */
export function ConsequenceList({ consequences }: { consequences: ShareConsequence[] }) {
  return (
    <ul className="mt-2 grid list-disc gap-1 pl-5 [overflow-wrap:anywhere]">
      {consequences.map((item) => {
        const money = (value: string) => formatMoney(value, item.currency);
        const moved = item.toCurrency !== undefined;
        const owedBack = !moved && item.to !== null && compare(item.paid, item.to, item.currency) > 0;
        return (
          <li key={item.participantId}>
            <span className="font-semibold">{item.participantName}</span>:{" "}
            {item.to === null ? "invitation withdrawn" : `share ${money(item.from)} → ${formatMoney(item.to, item.toCurrency ?? item.currency)}`}
            {moved ? ". They will be asked to accept it again" : ""}
            {owedBack ? `. ${money(subtract(item.paid, item.to!, item.currency))} is owed back to them` : ""}
            {item.pendingRequestIds.length ? ". They have a pending payment request, which stays approvable" : ""}
          </li>
        );
      })}
    </ul>
  );
}

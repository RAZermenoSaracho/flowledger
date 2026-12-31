import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formatMoney } from "../../utils/currency";
import { ConsequenceList } from "../ConsequenceList";

const base = { currency: "MXN", paid: "0", acceptance: "accepted", pendingRequestIds: [] };

describe("ConsequenceList", () => {
  it("says what changes for each person, what is owed back and what is still pending", () => {
    render(
      <ConsequenceList
        consequences={[
          { ...base, participantId: "1", participantName: "@bea", from: "100", to: "0", paid: "60" },
          { ...base, participantId: "2", participantName: "@cal", from: "50", to: null },
          { ...base, participantId: "3", participantName: "@dee", from: "80", to: "40", pendingRequestIds: ["r"] }
        ]}
      />
    );

    const [bea, cal, dee] = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(bea).toMatch(/@bea: share .*100.* → .*0.*60.* is owed back/);
    expect(cal).toBe("@cal: invitation withdrawn");
    expect(dee).toContain("pending payment request");
    expect(dee).not.toContain("owed back");
  });

  it("names both currencies of a share that moves and says it must be accepted again", () => {
    render(<ConsequenceList consequences={[{ ...base, currency: "USD", toCurrency: "MXN", participantId: "1", participantName: "@bea", from: "50", to: "900" }]} />);

    expect(screen.getByRole("listitem").textContent).toBe(
      `@bea: share ${formatMoney("50", "USD")} → ${formatMoney("900", "MXN")}. They will be asked to accept it again`
    );
  });
});

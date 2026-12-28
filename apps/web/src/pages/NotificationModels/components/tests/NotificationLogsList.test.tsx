import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { makeNotificationRun, notificationModelHandlers, notificationPage } from "../../../../tests/mocks/handlers";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { NotificationLogsList } from "../NotificationLogsList";

const API = "http://localhost:4000";

describe("NotificationLogsList", () => {
  it("shows status, reason, transaction link and retained text; omits cleared text", async () => {
    server.use(
      ...notificationModelHandlers({
        logs: [
          makeNotificationRun({ id: "l1", status: "completed", finishedAt: "2026-11-13T10:01:00.000Z", transactionId: "tx-9", text: "Compraste $10" }),
          makeNotificationRun({ id: "l2", status: "skipped", finishedAt: "2026-11-13T10:02:00.000Z", reason: "promotion", text: null })
        ]
      })
    );
    renderWithProviders(<NotificationLogsList modelId="nm-1" />);

    expect(await screen.findByText("Completed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View transaction" })).toHaveAttribute("href", "/transactions/tx-9");
    expect(screen.getByText("Compraste $10")).toBeInTheDocument();
    expect(screen.getByText("promotion")).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("shows only the run named in the URL and offers the way back", async () => {
    let query: unknown;
    server.use(
      http.get(`${API}/notification-models/nm-1/logs`, ({ request }) => {
        query = JSON.parse(new URL(request.url).searchParams.get("query")!);
        return HttpResponse.json(notificationPage([makeNotificationRun({ id: "l1", status: "failed", reason: "boom" })]));
      })
    );
    renderWithProviders(<NotificationLogsList modelId="nm-1" />, { route: "/notification-models/nm-1?tab=logs&run=l1" });

    expect(await screen.findByText("boom")).toBeInTheDocument();
    expect(query).toMatchObject({ where: { field: "id", op: "=", value: "l1" } });
    expect(screen.getByRole("link", { name: "Show all logs" })).toHaveAttribute("href", "/notification-models/nm-1?tab=logs");
  });

  it("says the named run is not available when it has expired or is not the caller's", async () => {
    server.use(...notificationModelHandlers());
    renderWithProviders(<NotificationLogsList modelId="nm-1" />, { route: "/notification-models/nm-1?tab=logs&run=gone" });
    expect(await screen.findByText("This run is no longer available.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Show all logs" })).toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    server.use(...notificationModelHandlers());
    renderWithProviders(<NotificationLogsList modelId="nm-1" />);
    expect(await screen.findByText("No finished runs yet.")).toBeInTheDocument();
  });
});

import { isTradeType } from "@flowledger/shared";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card } from "../../components/Card";
import { PartialDataNotice } from "../../components/PartialDataNotice";
import { RateNotice } from "../../components/RateNotice";
import { useAuth } from "../../hooks/useAuth";
import { useFinancialOverview } from "../../hooks/useFinancialOverview";
import { getMonthlyCashflowReport, getSummaryReport } from "../../services/reports.client";
import { listTransactions } from "../../services/transactions.client";
import { formatCompactMoney, formatMoney } from "../../utils/currency";
import { activeTimeZone, transactionDateNowInputValue } from "../../utils/dateTime";
import { NetWorthCard } from "./components/NetWorthCard";

/** The current calendar month in the active zone: inclusive day bounds and a display name. */
function currentMonth() {
  const [year, month] = transactionDateNowInputValue().split("-").map(Number) as [number, number];
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const name = new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });
  return { dateFrom: `${prefix}-01`, dateTo: `${prefix}-${lastDay}`, name };
}

/** Landing page with this month's income and net expenses, estimated net worth, monthly cashflow and recent activity; each block loads and fails on its own. */
export function DashboardPage() {
  const auth = useAuth();
  const currency = auth.user?.preferredCurrency || "USD";
  const { dateFrom, dateTo, name: month } = currentMonth();
  const period = { dateFrom, dateTo, timeZone: activeTimeZone() };
  const summaryQuery = useQuery({
    queryKey: ["summary", period],
    queryFn: () => getSummaryReport(period)
  });
  const overviewQuery = useFinancialOverview();
  const cashflowQuery = useQuery({
    queryKey: ["cashflow"],
    queryFn: async () => getMonthlyCashflowReport({})
  });
  const transactionsQuery = useQuery({
    queryKey: ["transactions", "recent"],
    queryFn: async () =>
      (
        await listTransactions({
          sort: [{ field: "date", direction: "desc" }],
          pagination: { kind: "offset", page: 1, pageSize: 5 }
        })
      ).data
  });

  const summaryValue = (key: "totalIncome" | "totalNetExpenses") =>
    summaryQuery.data && !summaryQuery.isError
      ? formatMoney(summaryQuery.data.summary[key], summaryQuery.data.currency)
      : null;
  const cashflowCurrency = cashflowQuery.data?.currency ?? currency;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <section className="grid gap-4 lg:grid-cols-3">
          <Metric title="Total income" period={month} value={summaryValue("totalIncome")} failed={summaryQuery.isError} />
          <Metric title="Net expenses" period={month} value={summaryValue("totalNetExpenses")} failed={summaryQuery.isError} />
          <NetWorthCard query={overviewQuery} />
        </section>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Amounts in other currencies are converted at current rates.
        </p>
        <RateNotice notes={[summaryQuery.data, cashflowQuery.data]} />
      </div>

      <section className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <h2 className="text-lg font-semibold">Monthly cashflow</h2>
          <PartialDataNotice show={cashflowQuery.data?.partial === true && !cashflowQuery.data.excluded?.length} />
          {cashflowQuery.isError ? (
            <BlockError>Cashflow could not be loaded.</BlockError>
          ) : !cashflowQuery.data ? (
            <p className="mt-4 text-sm">Loading...</p>
          ) : (
            <div className="mt-4 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={cashflowQuery.data.cashflow} margin={{ top: 12, right: 8, bottom: 8, left: 0 }}>
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} tickMargin={8} />
                  <YAxis
                    tickFormatter={(value) => formatCompactMoney(Number(value), cashflowCurrency)}
                    tick={{ fontSize: 12 }}
                    width={64}
                  />
                  <Tooltip formatter={(value) => formatMoney(Number(value), cashflowCurrency)} />
                  <Area type="monotone" dataKey="reportIncome" name="Income" stroke="#176b52" fill="#dff8ea" />
                  <Area type="monotone" dataKey="reportExpenses" name="Net expenses" stroke="#f97359" fill="#ffe1da" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card>
          <h2 className="text-lg font-semibold">Recent activity</h2>
          <div className="mt-4 grid gap-3">
            {transactionsQuery.isError ? (
              <BlockError>Recent activity could not be loaded.</BlockError>
            ) : !transactionsQuery.data ? (
              <p className="text-sm">Loading...</p>
            ) : transactionsQuery.data.map((transaction) => (
              <div key={transaction.id} className="flex items-center justify-between gap-3 rounded-md bg-slate-50 p-3 text-sm dark:bg-slate-950">
                <span className="min-w-0 break-words">{transaction.name}</span>
                <span
                  className={
                    transaction.type === "income"
                      ? "shrink-0 whitespace-nowrap tabular-nums font-semibold text-pine dark:text-emerald-300"
                      : transaction.type === "transfer" || isTradeType(transaction.type)
                        ? "shrink-0 whitespace-nowrap tabular-nums font-semibold text-slate-700 dark:text-slate-200"
                        : "shrink-0 whitespace-nowrap tabular-nums font-semibold text-coral dark:text-orange-300"
                  }
                >
                  {formatMoney(transaction.amount, transaction.executionCurrency)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </section>
    </div>
  );
}

function BlockError({ children }: { children: string }) {
  return <p className="mt-2 text-sm text-red-600 dark:text-red-400">{children}</p>;
}

function Metric({ title, period, value, failed }: { title: string; period: string; value: string | null; failed: boolean }) {
  return (
    <Card>
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{title}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">{period}</p>
      {failed ? (
        <BlockError>Could not be loaded.</BlockError>
      ) : value === null ? (
        <p className="mt-2 text-sm">Loading...</p>
      ) : (
        <p className="mt-2 whitespace-nowrap tabular-nums text-lg font-bold xl:text-xl">{value}</p>
      )}
    </Card>
  );
}

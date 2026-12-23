import { routes } from "../constants/routes";
import { Button } from "./Button";
import { Card } from "./Card";

/**
 * What the router shows when a page throws. It says nothing about the error (the router logs it to
 * the console), and both ways out load the app again.
 */
export function RouteError() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4 text-ink dark:bg-slate-950 dark:text-slate-100">
      <Card className="grid w-full max-w-md justify-items-center gap-3 text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">This page could not be shown.</p>
        <Button type="button" onClick={() => window.location.reload()}>
          Reload
        </Button>
        <a href={routes.dashboard} className="text-sm text-pine underline dark:text-emerald-300">
          Go to the home page
        </a>
      </Card>
    </main>
  );
}

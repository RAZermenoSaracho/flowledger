import { CopyButton } from "./CopyButton";

/** Labelled monospace value, line breaks kept, with a `CopyButton` beside it (under it below `sm`); `copyLabel` is the button's accessible name. */
export function CopyRow({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  return (
    <div className="mt-3 grid gap-1">
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
        <code className="w-full min-w-0 whitespace-pre-wrap break-all rounded-md bg-slate-100 p-2 text-xs dark:bg-slate-800 sm:flex-1">{value}</code>
        <CopyButton value={value} label={copyLabel} />
      </div>
    </div>
  );
}

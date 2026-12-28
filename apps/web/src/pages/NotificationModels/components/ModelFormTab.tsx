import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../../components/Button";
import { CopyRow } from "../../../components/CopyRow";
import { EditableField, editableControlClassName } from "../../../components/EditableField";
import { routes } from "../../../constants/routes";
import { notificationEndpointUrl } from "../../../services/notificationModels.client";
import type { FormDraft } from "../../../types/common.types";
import type { NotificationModel } from "../../../types/notificationModels.types";
import { publicationLabel } from "../utils/notificationDisplay";
import { useBindingOptions } from "../hooks/useBindingOptions";
import type { NotificationModelDraft } from "../types/notificationModels.types";
import type { useRulesSync } from "../hooks/useRulesSync";
import { ModelRulesBuilder } from "./ModelRulesBuilder";
import { ModelSettingsList } from "./ModelSettingsList";
import { ModelSlotsTable } from "./ModelSlotsTable";
import { ModelUpdateDialog } from "./ModelUpdateDialog";

const NOTIFY_FIELDS = [
  ["notifyOnSuccess", "Notify on success"],
  ["notifyOnFailure", "Notify on failure"],
  ["notifyOnSkip", "Notify on skip"]
] as const;

/** Form tab: a General block (name, active state, read-only publication status, outcome notification settings, description), ingest endpoint with request example (saved models), slots with bindings, the processing rules builder, settings, and library origin/version. */
export function ModelFormTab({ draft, model, rules }: { draft: FormDraft<NotificationModelDraft>; model: NotificationModel | null; rules: ReturnType<typeof useRulesSync> }) {
  const options = useBindingOptions();
  const [updating, setUpdating] = useState(false);
  const { values } = draft;

  function field(key: keyof NotificationModelDraft) {
    return {
      error: draft.fieldErrors[key],
      dirty: draft.changedKeys.includes(key),
      onRevert: () => draft.revertField(key)
    };
  }

  const endpoint = model ? notificationEndpointUrl(model.endpointPath) : null;
  const example = endpoint
    ? `curl -X POST ${endpoint} \\\n  -H "Authorization: Bearer <ingest key>" \\\n  -H "Content-Type: application/json" \\\n  -d '{"text": "…"}'`
    : null;

  return (
    <div className="grid gap-6">
      <section aria-labelledby="model-general-title">
        <h3 id="model-general-title" className="text-sm font-semibold">General</h3>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <EditableField label="Name" {...field("name")}>
            <input className={editableControlClassName} value={values.name} onChange={(event) => draft.setField("name", event.target.value)} />
          </EditableField>
          <EditableField label="Active" {...field("isActive")}>
            <input type="checkbox" className="h-5 w-5" checked={values.isActive} onChange={(event) => draft.setField("isActive", event.target.checked)} />
          </EditableField>
          <div>
            <p className="text-sm font-medium">Library</p>
            <p className="mt-1 text-sm">{publicationLabel(model?.publication)}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Use Publish or Unpublish in the record menu.</p>
          </div>
          <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
            {NOTIFY_FIELDS.map(([key, label]) => (
              <EditableField key={key} label={label} {...field(key)}>
                <input type="checkbox" className="h-5 w-5" checked={values[key]} onChange={(event) => draft.setField(key, event.target.checked)} />
              </EditableField>
            ))}
            <p className="text-xs text-slate-500 sm:col-span-3 dark:text-slate-400">At most one failure notification per clock hour. Skipped includes messages that match no rule, for example after your bank changes its message format. The Logs tab always lists them, like every run.</p>
          </div>
          <div className="sm:col-span-2">
            <EditableField label="Description" {...field("description")}>
              <textarea
                className={`${editableControlClassName} min-h-24 [field-sizing:content]`}
                rows={4}
                value={values.description}
                onChange={(event) => draft.setField("description", event.target.value)}
              />
            </EditableField>
          </div>
        </div>
      </section>

      {endpoint && example ? (
        <section aria-label="Ingest endpoint">
          <h3 className="text-sm font-semibold">Ingest endpoint</h3>
          <CopyRow label="Endpoint URL" value={endpoint} copyLabel="Copy endpoint URL" />
          <CopyRow label="Request example" value={example} copyLabel="Copy request example" />
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            Authenticate with an ingest-only API key.{" "}
            <Link className="text-pine underline" to={`${routes.profile}?tab=security`}>
              Create an ingest key
            </Link>
          </p>
        </section>
      ) : (
        <p className="text-sm text-slate-500 dark:text-slate-400">Save the model to get its ingest endpoint.</p>
      )}

      <ModelSlotsTable
        slots={values.slots}
        bindings={values.bindings}
        options={options}
        error={draft.fieldErrors.slots}
        onChange={draft.update}
      />
      <ModelRulesBuilder sync={rules} slots={values.slots} />
      <ModelSettingsList settings={values.settings} error={draft.fieldErrors.settings} onChange={(next) => draft.setField("settings", next)} />

      {model?.sourceVersionId ? (
        <section aria-label="Origin">
          <h3 className="text-sm font-semibold">Origin</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Installed from the library
            {model.update?.installedVersion ? `, version ${model.update.installedVersion}` : ""}.
            {model.update?.available ? ` Version ${model.update.latestVersion} is available.` : ""}
            {model.update?.localCodeModified ? " The code was modified locally." : ""}
          </p>
          {model.update?.available ? (
            <Button type="button" className="mt-2" onClick={() => setUpdating(true)}>
              Update to version {model.update.latestVersion}
            </Button>
          ) : null}
          {updating ? <ModelUpdateDialog model={model} onClose={() => setUpdating(false)} /> : null}
        </section>
      ) : null}
    </div>
  );
}

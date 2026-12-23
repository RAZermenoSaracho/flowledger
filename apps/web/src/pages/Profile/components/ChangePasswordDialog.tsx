import { useQuery } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { Button } from "../../../components/Button";
import { TextInput } from "../../../components/FormField";
import { ModalDialog } from "../../../components/ModalDialog";
import * as apiKeysClient from "../../../services/apiKeys.client";
import * as oauthClient from "../../../services/oauth.client";
import { usePasswordChange } from "../hooks/usePasswordChange";

/**
 * Modal change-password form (current, new, confirm). Mount it only while open so the fields
 * start empty each time; Escape and Cancel call `onCancel`, success calls `onChanged` with whether API keys and connected apps were revoked.
 * Validation and server errors (e.g. wrong current password) render inline.
 */
export function ChangePasswordDialog({
  onCancel,
  onChanged
}: {
  onCancel: () => void;
  onChanged: (revokedAccess: boolean) => void;
}) {
  const p = usePasswordChange();
  const keys = useQuery({
    queryKey: ["api-keys"],
    queryFn: () => apiKeysClient.listApiKeys().then((r) => r.apiKeys)
  }).data;
  const grants = useQuery({
    queryKey: ["oauth-grants"],
    queryFn: () => oauthClient.listOAuthGrants().then((r) => r.grants)
  }).data;
  const activeKeys = keys?.filter(
    (key) => !key.revokedAt && (!key.expiresAt || new Date(key.expiresAt) > new Date())
  ).length;
  const counts =
    activeKeys === undefined || !grants
      ? ""
      : ` (${activeKeys} ${activeKeys === 1 ? "key" : "keys"}, ${grants.length} ${grants.length === 1 ? "app" : "apps"})`;

  async function submit(event: FormEvent) {
    if (await p.submit(event)) onChanged(p.revokeAccess);
  }

  return (
    <ModalDialog
      titleId="change-password-title"
      title="Change password"
      titleClassName="mb-4 text-lg font-semibold"
      onCancel={onCancel}
    >
      <form className="grid gap-4" onSubmit={submit}>
        <TextInput
          label="Current password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={p.currentPassword}
          onChange={(event) => p.setCurrentPassword(event.target.value)}
          required
          maxLength={128}
        />
        <TextInput
          label="New password"
          type="password"
          autoComplete="new-password"
          value={p.newPassword}
          onChange={(event) => p.setNewPassword(event.target.value)}
          required
          minLength={8}
          maxLength={128}
        />
        <TextInput
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={p.confirmPassword}
          onChange={(event) => p.setConfirmPassword(event.target.value)}
          required
          minLength={8}
          maxLength={128}
        />
        <label className="flex min-h-11 items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1 shrink-0"
            checked={p.revokeAccess}
            onChange={(event) => p.setRevokeAccess(event.target.checked)}
          />
          <span className="min-w-0">
            Also revoke all API keys and connected apps{counts}. Integrations using them, including notification
            ingest keys, will stop working.
          </span>
        </label>
        {p.error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {p.error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={p.isPending}>
            Change password
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}

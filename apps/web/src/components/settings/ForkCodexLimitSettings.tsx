import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import { DEFAULT_SERVER_SETTINGS, MAX_CODEX_SUBAGENTS } from "@t3tools/contracts/settings";
import { msg, useGT, useMessages } from "gt-react";
import { useState } from "react";
import { useUpdatePrimarySettings } from "../../hooks/useSettings";
import { usePrimaryEnvironment } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow, SettingsUnavailableGroup } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const defaults = DEFAULT_SERVER_SETTINGS.codexSubagentLimits;
type Limits = typeof defaults;
const efforts = [
  ["low", msg("Low")],
  ["medium", msg("Medium")],
  ["high", msg("High")],
  ["xhigh", msg("Extra high")],
  ["max", msg("Max")],
  ["ultra", msg("Ultra")],
  ["persistent", msg("Persistent")],
] as const;

export function ForkCodexLimitSettings() {
  const gt = useGT();
  const primary = usePrimaryEnvironment();
  const canWrite = useEnvironmentScope(primary?.environmentId ?? null, AuthSettingsWriteScope);
  const config = primary?.serverConfig;
  const policy = config?.managedPolicy;
  let reason;
  if (!primary) reason = gt`Open this setting on the computer running Codex.`;
  else if (primary.connection.phase !== "connected") {
    reason = gt`Reconnect the selected environment to change this setting.`;
  } else if (!config) reason = gt`Loading…`;
  else if (policy && isManagedSettingPath(policy, "codexSubagentLimits")) {
    reason = gt`Managed by ${{ organization: policy.organization }}.`;
  } else if (!canWrite) {
    reason = gt`This connection lacks permission to change settings on the primary environment.`;
  }
  return (
    <LimitControls
      key={primary?.environmentId}
      stored={config?.settings.codexSubagentLimits ?? defaults}
      reason={reason}
    />
  );
}

function LimitControls({ stored, reason }: { stored: Limits; reason: string | undefined }) {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const update = useUpdatePrimarySettings();
  const [saving, setSaving] = useState(false);
  const [edits, setEdits] = useState<Partial<Record<(typeof efforts)[number][0], string>>>({});
  // The response can beat the config stream. Use its values until another limits snapshot arrives.
  const [confirmed, setConfirmed] = useState<{ before: Limits; next: Limits } | null>(null);
  if (confirmed && confirmed.before !== stored) setConfirmed(null);
  const limits = confirmed?.next ?? stored;
  const disabled = reason !== undefined || saving;
  const customized = limits.enabled || efforts.some(([key]) => limits[key] !== defaults[key]);
  const dirty = efforts.some(
    ([key]) => edits[key] !== undefined && Number(edits[key]) !== limits[key],
  );
  const save = (next: Limits) => {
    if (disabled) return;
    setSaving(true);
    update(
      { codexSubagentLimits: next },
      {
        onFailed: () => setSaving(false),
        onSaved: () => {
          setSaving(false);
          setConfirmed({ before: stored, next });
          setEdits({});
        },
      },
    );
  };

  return (
    <SettingsUnavailableGroup message={reason}>
      <SettingsRow
        {...setting("fork-codex-limits")}
        description={gt`Off by default. Limit concurrent Codex subagents on this computer from the next turn. Ultra can delegate automatically, which can increase usage.`}
        resetAction={
          reason === undefined && customized ? (
            <SettingResetButton
              ariaLabel={gt`Reset Codex subagent limits`}
              disabled={disabled}
              onClick={() => save(defaults)}
            />
          ) : null
        }
        control={
          <Switch
            aria-label={gt`Subagent limits by reasoning effort`}
            disabled={disabled}
            checked={limits.enabled}
            onCheckedChange={(enabled) => save({ ...limits, enabled })}
          />
        }
      />
      {limits.enabled ? (
        <form
          className="space-y-3 px-3 pb-4 sm:px-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!dirty) return;
            const next = { ...limits };
            for (const [key] of efforts) {
              if (edits[key] !== undefined) next[key] = Number(edits[key]);
            }
            save(next);
          }}
        >
          <fieldset disabled={disabled} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {efforts.map(([key, label]) => (
              <label key={key} className="grid gap-1.5 text-xs font-medium">
                {m(label)}
                <Input
                  size="sm"
                  type="number"
                  min={1}
                  max={MAX_CODEX_SUBAGENTS}
                  required
                  name={key}
                  value={edits[key] ?? String(limits[key])}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    const next = { ...edits };
                    if (value === String(limits[key])) delete next[key];
                    else next[key] = value;
                    setEdits(next);
                  }}
                />
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">{gt`The main agent does not count toward the limit.`}</p>
            <Button
              type="submit"
              size="sm-multiline"
              className="max-w-full"
              disabled={!dirty || disabled}
            >{gt`Save limits`}</Button>
          </div>
        </form>
      ) : null}
    </SettingsUnavailableGroup>
  );
}

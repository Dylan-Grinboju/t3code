import { DEFAULT_SERVER_SETTINGS, MAX_CODEX_SUBAGENTS } from "@t3tools/contracts/settings";
import { msg, useGT, useMessages } from "gt-react";
import { useState } from "react";
import {
  usePrimarySettings,
  usePrimarySettingsAvailable,
  useUpdatePrimarySettings,
} from "../../hooks/useSettings";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow, SettingsUnavailableGroup } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const defaults = DEFAULT_SERVER_SETTINGS.codexSubagentLimits;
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
  const setting = useSearchableSetting();
  const available = usePrimarySettingsAvailable();
  const limits = usePrimarySettings((settings) => settings.codexSubagentLimits);
  const update = useUpdatePrimarySettings();
  const customized = limits.enabled || efforts.some(([key]) => limits[key] !== defaults[key]);

  return (
    <SettingsUnavailableGroup
      message={available ? undefined : gt`Open this setting on the computer running Codex.`}
    >
      <SettingsRow
        {...setting("fork-codex-limits")}
        description={gt`Off by default. Limit concurrent Codex subagents on this computer from the next turn. Ultra can delegate automatically, which can increase usage.`}
        resetAction={
          available && customized ? (
            <SettingResetButton
              ariaLabel={gt`Reset Codex subagent limits`}
              onClick={() => update({ codexSubagentLimits: defaults })}
            />
          ) : null
        }
        control={
          <Switch
            aria-label={gt`Subagent limits by reasoning effort`}
            disabled={!available}
            checked={limits.enabled}
            onCheckedChange={(enabled) => update({ codexSubagentLimits: { ...limits, enabled } })}
          />
        }
      />
      {available && limits.enabled ? (
        <LimitFields key={JSON.stringify(limits)} limits={limits} />
      ) : null}
    </SettingsUnavailableGroup>
  );
}

function LimitFields({ limits }: { limits: typeof defaults }) {
  const gt = useGT();
  const m = useMessages();
  const update = useUpdatePrimarySettings();
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="space-y-3 px-3 pb-4 sm:px-4"
      onChange={() => setDirty(true)}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const next = { ...limits };
        for (const [key] of efforts) next[key] = Number(data.get(key));
        setSaving(true);
        update(
          { codexSubagentLimits: next },
          {
            onFailed: () => setSaving(false),
            onSaved: () => {
              setSaving(false);
              setDirty(false);
            },
          },
        );
      }}
    >
      <fieldset disabled={saving} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
              defaultValue={limits[key]}
            />
          </label>
        ))}
      </fieldset>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">{gt`The main agent does not count toward the limit.`}</p>
        <Button type="submit" size="sm" disabled={!dirty || saving}>{gt`Save limits`}</Button>
      </div>
    </form>
  );
}

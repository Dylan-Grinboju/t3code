import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { useGT } from "gt-react";
import { useState } from "react";

import { readEnvironmentThreadGroupsEnabled, readThreadShells } from "../../state/entities";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { useEnvironmentsWithScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { planYosiGroupImport, useYosiGroupImport } from "./yosiGroupImport";

export function YosiGroupImportSetting() {
  const groupImport = useYosiGroupImport();
  if (groupImport.pending.length === 0) return null;
  return <YosiGroupImportRow {...groupImport} />;
}

function YosiGroupImportRow({ pending, recordCompleted }: ReturnType<typeof useYosiGroupImport>) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const connected = useConnectedEnvironmentIds();
  const canOperate = useEnvironmentsWithScope(
    connected.map((environmentId) => ({ environmentId })),
    AuthOrchestrationOperateScope,
  );
  const setGroup = useOrchestrationCommand(threadEnvironment.setGroup, { reportFailure: false });
  const [busy, setBusy] = useState(false);

  async function importGroups() {
    setBusy(true);
    const eligible = new Set(
      connected.filter((id) => canOperate.has(id) && readEnvironmentThreadGroupsEnabled(id)),
    );
    const { changes, completed, conflicts, unavailable } = planYosiGroupImport(
      pending,
      readThreadShells(),
      eligible,
    );
    const results = await Promise.all(
      changes.map(async ({ key, thread, group }) => {
        const result = await setGroup({
          environmentId: thread.environmentId,
          input: { threadId: thread.id, group, expectedGroup: null },
        });
        return result._tag === "Success" ? [key] : [];
      }),
    );
    const copied = results.flat();
    const imported = copied.length + completed.length;
    const waiting = unavailable + changes.length - copied.length;
    setBusy(false);
    toastManager.add({
      type: waiting > 0 || conflicts > 0 ? "info" : "success",
      title:
        imported === 0
          ? gt`No Yosi memberships imported`
          : gt`Imported or already present (${{ imported }})`,
      description:
        waiting > 0 || conflicts > 0
          ? gt`Unavailable or failed (${{ waiting }}). Kept in another group (${{ conflicts }}). You can retry after reviewing these threads.`
          : undefined,
    });
    if (imported > 0) recordCompleted([...completed, ...copied]);
  }

  return (
    <SettingsSection id="fork-yosi-group-import" title={gt`Thread groups`}>
      <SettingsRow
        {...setting("yosi-group-import")}
        description={gt`Turn on Thread groups in Labs for each machine first. Import copies memberships from this browser and keeps any existing upstream memberships.`}
        control={
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={gt`Import Yosi groups`}
            disabled={busy || canOperate.size === 0}
            onClick={() => void importGroups()}
          >
            {busy ? gt`Importing…` : gt`Import`}
          </Button>
        }
      />
    </SettingsSection>
  );
}

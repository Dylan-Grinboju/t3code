import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { appAtomRegistry } from "../../rpc/atomRegistry";

export const botSettingsThreadAtom = Atom.make<ScopedThreadRef | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("bot:settings-thread"),
);

export function openBotSettings(threadRef: ScopedThreadRef): void {
  appAtomRegistry.set(botSettingsThreadAtom, threadRef);
}

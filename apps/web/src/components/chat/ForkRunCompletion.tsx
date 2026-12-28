import { CircleCheckIcon } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import type { TimelineLatestRun } from "./MessagesTimeline.logic";

export function ForkRunCompletion({
  run,
  detailBehind,
  duration,
}: {
  run: Pick<TimelineLatestRun, "runId" | "status"> | null;
  detailBehind: boolean;
  duration: number;
}) {
  const badge = useRef<HTMLDivElement>(null);
  const id = run?.runId;
  const status = run?.status;
  const activeRunId = useRef<TimelineLatestRun["runId"] | undefined>(undefined);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Play the completion cue only for a live run, never when revisiting its transcript.
  useLayoutEffect(() => {
    if (detailBehind) return;
    const previous = activeRunId.current;
    activeRunId.current =
      status === "preparing" ||
      status === "starting" ||
      status === "running" ||
      status === "waiting"
        ? id
        : undefined;
    if (!badge.current || !duration || status !== "completed" || previous !== id) return;
    const animation = badge.current.animate(
      [
        { opacity: 0, transform: "translateY(6px) scale(.75)" },
        { opacity: 1, transform: "scale(1.1)", offset: 0.23 },
        { opacity: 1, transform: "scale(1)", offset: 0.4 },
        { opacity: 1, offset: 0.72 },
        { opacity: 0, transform: "translateY(-4px)" },
      ],
      { duration: duration * 2, easing: "ease-out" },
    );
    return () => animation.cancel();
  }, [duration, detailBehind, id, status]);
  return (
    <div
      aria-hidden
      ref={badge}
      className="pointer-events-none absolute end-4 top-4 z-10 rounded-full bg-background p-1 text-success-foreground opacity-0"
    >
      <CircleCheckIcon className="size-5" />
    </div>
  );
}

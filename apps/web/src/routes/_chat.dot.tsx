import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/dot")({
  beforeLoad: () => {
    if (!window.desktopBridge?.watchDot) throw redirect({ to: "/", replace: true });
  },
});

import { createFileRoute, redirect } from "@tanstack/react-router";
import { DotConversation } from "../components/bots/DotConversation";

export const Route = createFileRoute("/_chat/dot")({
  beforeLoad: () => {
    if (!window.desktopBridge?.watchDot) throw redirect({ to: "/", replace: true });
  },
  component: DotConversation,
});

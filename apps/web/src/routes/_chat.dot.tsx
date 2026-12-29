import { createFileRoute, redirect } from "@tanstack/react-router";

import { readDotEnabled } from "../hooks/useDotEnabled";

export const Route = createFileRoute("/_chat/dot")({
  beforeLoad: () => {
    if (!readDotEnabled()) throw redirect({ to: "/", replace: true });
  },
});

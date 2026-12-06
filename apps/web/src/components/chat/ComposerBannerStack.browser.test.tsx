import { InfoIcon } from "lucide-react";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { ComposerBannerStack } from "./ComposerBannerStack";

it("toggles a composer disclosure from its title and keeps its actions independent", async () => {
  function ReviewStrip() {
    const [expanded, onOpenChange] = useState(false);
    return (
      <ComposerBannerStack
        items={[
          {
            id: "waiting-reviews",
            variant: "default",
            icon: <InfoIcon />,
            title: "Waiting reviews (1)",
            disclosure: { expanded, onOpenChange },
            children: <button type="button">Draft</button>,
          },
        ]}
      />
    );
  }
  await using screen = await render(<ReviewStrip />);
  const title = screen.getByText("Waiting reviews (1)");
  const header = screen.getByRole("button", { name: "Waiting reviews (1)" });
  await title.click();
  await expect.element(header).toHaveAttribute("aria-expanded", "true");
  await screen.getByRole("button", { name: "Draft" }).click();
  await expect.element(header).toHaveAttribute("aria-expanded", "true");
  await title.click();
  await expect.element(header).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{Enter}");
  await expect.element(header).toHaveAttribute("aria-expanded", "true");
});

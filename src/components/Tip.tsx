import type { ReactElement } from "react";
import { Tooltip } from "@heroui/react";

interface Props {
  label: string;
  placement?: "top" | "bottom" | "left" | "right";
  children: ReactElement;
}

export default function Tip({ label, placement = "top", children }: Props) {
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger>{children}</Tooltip.Trigger>
      <Tooltip.Content placement={placement}>{label}</Tooltip.Content>
    </Tooltip>
  );
}

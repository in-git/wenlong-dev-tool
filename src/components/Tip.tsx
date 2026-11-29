import type { ReactElement } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

interface Props {
  label: string;
  placement?: "top" | "bottom" | "left" | "right";
  children: ReactElement;
}

export default function Tip({ label, placement = "top", children }: Props) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={placement}>{label}</TooltipContent>
    </Tooltip>
  );
}

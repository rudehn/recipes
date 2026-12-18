import { TextLink, cn } from "@rudehn/ui";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

/**
 * The way back to the list a page was opened from: an arrow and the list's
 * name. As tall as a control, so the two are easy to hit, and 16px on a touch
 * screen like the app's other touch text.
 */
export function BackLink({
  to,
  className,
  children,
}: {
  to: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <TextLink
      className={cn(
        "inline-flex min-h-(--control-height-comfortable) items-center gap-1.5 self-start text-sm font-medium no-underline hover:underline pointer-coarse:text-base",
        className,
      )}
      render={<Link to={to} />}
    >
      <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
      {children}
    </TextLink>
  );
}

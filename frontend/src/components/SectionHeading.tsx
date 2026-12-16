import type { ReactNode, Ref } from "react";

/**
 * A card's header with its count muted beside the title, which CardHeader's
 * string title cannot hold. The heading takes focus when a link or an action
 * sends it there, so it can be given a ref, and a description can describe
 * a control under it, so it can be given an id.
 */
export function SectionHeading({
  title,
  count,
  description,
  descriptionId,
  actions,
  headingRef,
}: {
  title: string;
  count?: number;
  description?: string;
  descriptionId?: string;
  actions?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <div
      className={`mb-4 flex flex-wrap justify-between gap-x-4 gap-y-2 ${
        description === undefined ? "min-h-(--control-height) items-center" : "items-start"
      }`}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h2
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className="m-0 text-xl font-semibold tracking-tight text-foreground wrap-anywhere outline-none"
        >
          {title}
          {/* The space outside the count's span, where an accessible name keeps it. */}
          {count !== undefined && (
            <>
              {" "}
              <span className="font-normal text-muted-foreground">{count}</span>
            </>
          )}
        </h2>
        {description !== undefined && (
          <p id={descriptionId} className="m-0 text-sm text-pretty text-muted-foreground">{description}</p>
        )}
      </div>
      {actions}
    </div>
  );
}

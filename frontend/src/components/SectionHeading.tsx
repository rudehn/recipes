import type { ReactNode, Ref } from "react";

/**
 * A card's header with its count muted beside the title, which CardHeader's
 * string title cannot hold. The heading takes focus when a link or an action
 * sends it there, so it can be given a ref, and a description can describe
 * a control under it, so it can be given an id. Level 3 is a smaller fact
 * card's heading, as in a page's side column, set close above what it heads.
 */
export function SectionHeading({
  title,
  count,
  description,
  descriptionId,
  actions,
  headingRef,
  level = 2,
}: {
  title: string;
  count?: number;
  description?: ReactNode;
  descriptionId?: string;
  actions?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  const small = level === 3;
  return (
    <div
      className={`flex flex-wrap justify-between gap-x-4 gap-y-2 ${small ? "mb-2" : "mb-4"} ${
        description !== undefined ? "items-start" : small && !actions ? "" : "min-h-(--control-height) items-center"
      }`}
    >
      <div className={`flex min-w-0 flex-col ${small ? "gap-0.5" : "gap-1"}`}>
        <Heading
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className={`m-0 font-semibold tracking-tight text-foreground wrap-anywhere outline-none ${
            small ? "text-base" : "text-xl"
          }`}
        >
          {title}
          {/* The space outside the count's span, where an accessible name keeps it. */}
          {count !== undefined && (
            <>
              {" "}
              <span className="font-normal text-muted-foreground">{count}</span>
            </>
          )}
        </Heading>
        {description !== undefined && (
          <p
            id={descriptionId}
            className={`m-0 text-pretty text-muted-foreground ${small ? "text-xs" : "text-sm"}`}
          >
            {description}
          </p>
        )}
      </div>
      {actions}
    </div>
  );
}

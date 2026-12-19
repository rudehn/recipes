import { TextLink, cn } from "@rudehn/ui";
import { Link } from "react-router-dom";

import { INLINE_LINK, LINE } from "./styles";

/**
 * What else wants seeing to, under a rule at the page's foot: the staples the
 * list will buy, and the ingredients that need a look. Each is left out when it has
 * nothing to say, and the rule goes with them.
 */
export function HomeNotes({ out, look }: { out: string[]; look: string | null }) {
  if (out.length === 0 && look === null) return null;
  return (
    <section
      aria-label="Needs attention"
      className={cn(
        "mt-8 grid grid-cols-2 gap-5 border-0 border-t border-solid border-border pt-4",
        "phone:grid-cols-1 phone:gap-3",
      )}
    >
      {out.length > 0 && (
        <p className={LINE}>
          <span className="font-medium text-warning-text">
            Out at home, already on the list:
          </span>{" "}
          {out.join(", ")}.
        </p>
      )}
      {look !== null && (
        <p className={LINE}>
          {look}{" "}
          <TextLink render={<Link to="/ingredients" />} className={INLINE_LINK}>
            Review them
          </TextLink>
        </p>
      )}
    </section>
  );
}

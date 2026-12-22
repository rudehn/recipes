import { Button, cn } from "@rudehn/ui";
import { X } from "lucide-react";
import { useCallback, useState } from "react";

import {
  canOfferInstall,
  dismissInstallHint,
  installHintDismissed,
} from "../installability";

/**
 * The nudge that turns a link into an app.
 *
 * iOS never offers to install a web app, so this is the offer - see
 * installability.ts for why the page has to make it itself, and for the rules
 * about when there is anything worth offering. Shown once, then never again.
 */

/** Names the region for a screen reader without the headline being read twice. */
const HEADLINE_ID = "install-hint-headline";

/** iOS's share glyph, drawn rather than described, since that is what to look for. */
function ShareGlyph() {
  return (
    <svg
      // Sits in a run of text, so it rides the line rather than the box: sized
      // to the type around it and nudged onto the baseline the words sit on.
      className="inline size-[1.05em] align-[-0.2em] text-primary-text"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label="Share"
      role="img"
    >
      <path d="M12 15.5V3" />
      <path d="M8 6.5 12 2.5l4 4" />
      <path d="M7.5 10H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V12a2 2 0 0 0-2-2h-1.5" />
    </svg>
  );
}

export function InstallHint() {
  /*
   * Both reads happen once, in a lazy initialiser. Neither answer can change
   * while this page is open: installing happens in Safari's own UI and launches
   * the app as a new page, so there is no moment where re-checking would tell
   * us something the mount did not.
   */
  const [offerable] = useState(canOfferInstall);
  const [dismissed, setDismissed] = useState(installHintDismissed);
  const showing = offerable && !dismissed;

  const dismiss = useCallback(() => {
    dismissInstallHint();
    setDismissed(true);
  }, []);

  if (!showing) return null;

  return (
    <aside
      // The shell gives the page room at its end for as long as this is up, so
      // the card does not park on top of the last row, where a phone leaves you.
      data-slot="install-hint"
      aria-labelledby={HEADLINE_ID}
      className={cn(
        // Pinned to the bottom because that is where it is pointing: Safari's
        // toolbar, and the share button in it, sit at the bottom of an iPhone
        // screen. The only part of the app anchored to that edge, so the only
        // one that needs the safe-area inset to stay clear of the home indicator.
        "fixed inset-x-3 bottom-[calc(--spacing(3)+env(safe-area-inset-bottom,0px))] z-30 mx-auto max-w-140",
        "flex items-center gap-3 rounded-xl border border-solid border-border bg-card px-4 py-3 shadow-lg",
        "font-sans tracking-normal",
        // Above the tab bar rather than under it, and tighter: on the small
        // phone this is offered to, three lines of it at the page's own type
        // were a fifth of the screen covering the list behind it.
        "phone:bottom-[calc(--spacing(3)+var(--tab-bar-height)+env(safe-area-inset-bottom,0px))]",
        "phone:gap-2 phone:px-3 phone:py-2.5",
      )}
    >
      <span className="flex flex-1 flex-col gap-0.5 text-sm/snug text-muted-foreground">
        <strong id={HEADLINE_ID} className="font-semibold text-foreground">Add Rude Food to your Home Screen</strong>
        {/*
          "In Safari" rather than "below": Safari puts the share button at the
          bottom on an iPhone but at the top on an iPad, and either way the user
          can move it. The glyph says what to look for, which is true everywhere;
          a direction is true on one device held one way.

          The quoted label is the string the user has to find in a menu, so it
          is the one phrase here that must not be split across a line break.
        */}
        <span>
          Tap <ShareGlyph /> in Safari, then{" "}
          <span className="whitespace-nowrap">“Add to Home Screen”.</span>
        </span>
      </span>
      <Button size="icon" variant="ghost" aria-label="Dismiss" onClick={dismiss}>
        <X aria-hidden="true" />
      </Button>
    </aside>
  );
}

import { Alert, Button, cn, EmptyState } from "@rudehn/ui";
import { WifiOff } from "lucide-react";

/**
 * The server's message as a sentence of its own. A message is often a bare
 * phrase ("Database is down"), which run straight into the next sentence would
 * read as one; one that already ends a sentence, perhaps inside a closing quote
 * or bracket, keeps its own stop rather than gaining a second.
 */
function asSentence(message: string): string {
  const trimmed = message.trimEnd();
  return /[.!?…]["'”’)\]]*$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * What a page shows when it could not load its data.
 *
 * Two shapes, because what is worth saying depends on whether the user is left
 * with anything.
 *
 * With nothing on screen this takes the page. It is deliberately distinct from
 * the empty states: those say "you have not added anything yet", which is the
 * one claim a self-hosted app must never make by accident when the truth is
 * that it could not reach the server.
 *
 * With data already showing - a refresh that failed, which on a phone away
 * from home is the usual way this goes - that data is worth more than the news
 * that it might be a few minutes old. The page keeps it and reports the
 * failure beside it, rather than replacing something useful with something
 * that is not.
 */
export function LoadFailure({
  what,
  message,
  onRetry,
  showing,
  className,
  inCard = false,
}: {
  /** What failed to load, as it reads after "Couldn't load": "your recipes". */
  what: string;
  message: string;
  onRetry: () => void;
  /** Whether the page still has data on screen from an earlier load. */
  showing: boolean;
  /**
   * The notice's spacing beside data still showing, in place of its gap
   * below (`mb-4`); a page whose column spaces its children passes "".
   */
  className?: string;
  /**
   * Whether the failure fills a Card rather than a page: its title then sits
   * a level below the card's own and at the card's size, as any EmptyState
   * inside a Card does.
   */
  inCard?: boolean;
}) {
  if (showing) {
    return (
      <Alert
        role="status"
        className={cn(className ?? "mb-4", "max-w-none")}
        action={
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        }
      >
        Showing the last version that loaded. {asSentence(message)}
      </Alert>
    );
  }

  return (
    <EmptyState
      as={inCard ? "h3" : "h2"}
      size={inCard ? "sm" : "md"}
      icon={<WifiOff aria-hidden="true" />}
      title={`Couldn't load ${what}`}
      description={`${asSentence(message)} Nothing has been lost.`}
      actions={
        <Button variant="primary" onClick={onRetry}>
          Try again
        </Button>
      }
      role="alert"
    />
  );
}

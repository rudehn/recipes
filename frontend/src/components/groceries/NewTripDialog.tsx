import { Button, Dialog, DialogClose } from "@rudehn/ui";

/**
 * Asked first, because it cannot be taken back: the marks go, and so does the
 * record of what was sent, which is all that stops a second order of it.
 */
export function NewTripDialog({
  open,
  onOpenChange,
  onStart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Start a new trip?"
      description="This clears every Have it mark and forgets what was already sent to your Kroger cart."
      footer={
        <>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <Button
            variant="primary"
            onClick={() => {
              onOpenChange(false);
              onStart();
            }}
          >
            Start a new trip
          </Button>
        </>
      }
    />
  );
}

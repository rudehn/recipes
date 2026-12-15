import { Dialog } from "@rudehn/ui";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { dialogPresence, useDialogData } from "./useDialogData";

describe("useDialogData", () => {
  it("is closed with nothing to show until there is something", () => {
    const { result } = renderHook(() => useDialogData<string>(null));

    expect(result.current.data).toBeNull();
    expect(result.current.dialog.open).toBe(false);
  });

  it("opens on what it is given", () => {
    const { result } = renderHook(() => useDialogData("curry"));

    expect(result.current.data).toBe("curry");
    expect(result.current.dialog.open).toBe(true);
  });

  it("keeps the last thing shown while the dialog closes, and lets it go once it has", () => {
    const { result, rerender } = renderHook(({ value }) => useDialogData(value), {
      initialProps: { value: "curry" as string | null },
    });

    rerender({ value: null });
    expect(result.current.data).toBe("curry");
    expect(result.current.dialog.open).toBe(false);

    act(() => result.current.dialog.onOpenChangeComplete(false));
    expect(result.current.data).toBeNull();
  });

  it("shows the latest thing while open, and keeps that one", () => {
    const { result, rerender } = renderHook(({ value }) => useDialogData(value), {
      initialProps: { value: "curry" as string | null },
    });

    rerender({ value: "bread" });
    expect(result.current.data).toBe("bread");
    rerender({ value: null });
    expect(result.current.data).toBe("bread");
  });

  it("takes false and undefined as nothing to show", () => {
    const { result, rerender } = renderHook(({ value }) => useDialogData(value), {
      initialProps: { value: true as boolean | undefined },
    });

    rerender({ value: false });
    expect(result.current.dialog.open).toBe(false);
    rerender({ value: undefined });
    expect(result.current.dialog.open).toBe(false);
    expect(result.current.data).toBe(true);
  });

  it("stays open when opened again before the last close finished", () => {
    const { result, rerender } = renderHook(({ value }) => useDialogData(value), {
      initialProps: { value: "curry" as string | null },
    });

    rerender({ value: null });
    rerender({ value: "bread" });
    // A completion of the close that was cut short.
    act(() => result.current.dialog.onOpenChangeComplete(false));

    expect(result.current.data).toBe("bread");
    expect(result.current.dialog.open).toBe(true);
  });

  it("ignores the end of an opening", () => {
    const { result } = renderHook(() => useDialogData("curry"));

    act(() => result.current.dialog.onOpenChangeComplete(true));

    expect(result.current.data).toBe("curry");
  });

  it("keeps a Dialog's words in it until the Dialog has closed, then unmounts it", async () => {
    function Page() {
      const [line, setLine] = useState<string | null>("curry");
      const { data, dialog } = useDialogData(line);
      return data === null ? null : (
        <Dialog
          title={`Price ${data}`}
          {...dialog}
          onOpenChange={(open) => {
            if (!open) setLine(null);
          }}
        >
          {data}
        </Dialog>
      );
    }
    const user = userEvent.setup();
    render(<Page />);

    await user.click(await screen.findByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("curry")).not.toBeInTheDocument();
  });
});

describe("dialogPresence", () => {
  it("is open by default, and reachable", () => {
    expect(dialogPresence({})).toEqual({ open: true, onOpenChangeComplete: undefined });
  });

  it("makes a closing dialog inert, so a second tap on it lands nowhere", () => {
    const done = () => {};
    expect(dialogPresence({ open: false, onOpenChangeComplete: done })).toEqual({
      open: false,
      onOpenChangeComplete: done,
      inert: "",
    });
  });
});

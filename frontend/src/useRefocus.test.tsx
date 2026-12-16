import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, forwardRef, useImperativeHandle, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { neighbour, useRefocus } from "./useRefocus";

// What a test drives in the harness from outside: a focus request for one of
// its buttons, by name, and the list of buttons it draws.
interface Controls {
  ask(name: string): void;
  draw(names: string[]): void;
}

// A list of buttons, each with a Remove button that asks for focus on the
// next one down and removes its own row, as a delete in a real list does.
const Harness = forwardRef<Controls, { names: string[] }>(function Harness({ names: initial }, ref) {
  const [names, setNames] = useState(initial);
  const refocus = useRefocus();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  useImperativeHandle(ref, () => ({
    ask: (name) => refocus(() => buttons.current.get(name)),
    draw: setNames,
  }));

  return (
    <ul>
      {names.map((name, at) => (
        <li key={name}>
          <button
            ref={(button) => {
              if (button) buttons.current.set(name, button);
              else buttons.current.delete(name);
            }}
          >
            {name}
          </button>
          <button
            onClick={() => {
              const next = names[at + 1];
              refocus(() => buttons.current.get(next));
              setNames(names.filter((other) => other !== name));
            }}
          >
            Remove {name}
          </button>
        </li>
      ))}
    </ul>
  );
});

// Renders the harness over a, b and c, and hands back its controls.
function renderHarness(): Controls {
  const controls = createRef<Controls>();
  render(<Harness ref={controls} names={["a", "b", "c"]} />);
  if (!controls.current) throw new Error("the harness did not mount");
  return controls.current;
}

function button(name: string) {
  return screen.getByRole("button", { name });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useRefocus", () => {
  it("focuses the target once it is drawn, after the focused control unmounted", async () => {
    renderHarness();

    await userEvent.click(button("Remove b"));

    expect(button("c")).toHaveFocus();
  });

  it("waits for a later render when the target is not drawn yet", () => {
    const harness = renderHarness();
    act(() => button("b").focus());

    act(() => {
      harness.ask("d");
      harness.draw(["a", "c"]);
    });
    expect(document.body).toHaveFocus();

    act(() => harness.draw(["a", "c", "d"]));
    expect(button("d")).toHaveFocus();
  });

  it("waits while focus is still on the control", () => {
    const harness = renderHarness();
    act(() => button("b").focus());

    act(() => {
      harness.ask("c");
      harness.draw(["a", "b", "c"]);
    });
    expect(button("b")).toHaveFocus();

    act(() => harness.draw(["a", "c"]));
    expect(button("c")).toHaveFocus();
  });

  it("drops the request when focus moves somewhere on purpose", () => {
    const harness = renderHarness();
    act(() => button("b").focus());
    act(() => harness.ask("c"));

    act(() => button("a").focus());
    act(() => harness.draw(["a", "c"]));
    expect(button("a")).toHaveFocus();

    // Dropped, not waiting: losing a later does not bring the request back.
    act(() => harness.draw(["c"]));
    expect(document.body).toHaveFocus();
  });

  it("drops the request when its target already has focus", () => {
    // Left waiting, it would fire long after, once a later, unrelated
    // change had taken c away and put it back.
    const harness = renderHarness();
    act(() => button("c").focus());
    act(() => {
      harness.ask("c");
      harness.draw(["a", "b", "c"]);
    });
    expect(button("c")).toHaveFocus();

    act(() => harness.draw(["a", "b"]));
    act(() => harness.draw(["a", "b", "c"]));

    expect(document.body).toHaveFocus();
  });

  it("does not scroll to the target after a pointer press", async () => {
    // A tap or a click: focus still moves, for the next Tab and for
    // assistive technology, but the view stays where the person is.
    renderHarness();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    await userEvent.click(button("Remove b"));

    expect(button("c")).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it("scrolls the target into view after a keyboard press", async () => {
    // From the keyboard, following the control is the point.
    const user = userEvent.setup();
    renderHarness();
    await user.click(button("a"));
    await user.tab();
    await user.tab();
    await user.tab();
    expect(button("Remove b")).toHaveFocus();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    await user.keyboard("{Enter}");

    expect(button("c")).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: false });
  });

  it("scrolls the target into view after a click with no pointer, even after a tap", async () => {
    // A screen reader's browse-mode Enter, VoiceOver's VO-Space and Voice
    // Control click with a detail of 0 and no pointerdown; their users must
    // not have focus moved off screen.
    renderHarness();
    await userEvent.click(button("a"));
    act(() => button("Remove b").focus());
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    // In a task of its own, as a screen reader's click is.
    await new Promise((resolve) => setTimeout(resolve));
    fireEvent.click(button("Remove b"), { detail: 0 });

    expect(button("c")).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: false });
  });

  it("knows a tap made before it mounted, as after a tap that opened its page", async () => {
    await userEvent.click(document.body);
    const harness = renderHarness();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    act(() => {
      harness.ask("c");
      harness.draw(["a", "b", "c"]);
    });

    expect(button("c")).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it("drops the request when a pointer press puts focus on the page", async () => {
    // A click on blank space moves focus to the page with no focusin, so
    // only the press itself says the person moved on.
    const user = userEvent.setup();
    const harness = renderHarness();
    act(() => button("b").focus());
    act(() => harness.ask("c"));

    await user.click(document.body);
    expect(document.body).toHaveFocus();
    act(() => harness.draw(["a", "b", "c"]));

    expect(document.body).toHaveFocus();
  });

  it("drops the request when its component unmounts", () => {
    const error = vi.spyOn(console, "error");
    const controls = createRef<Controls>();
    const page = (shown: boolean, ticks: number) => (
      <>
        {shown && <Harness ref={controls} names={["a", "b", "c"]} />}
        <p>Ticked {ticks}</p>
      </>
    );
    const { rerender } = render(page(true, 0));
    act(() => button("b").focus());
    act(() => controls.current?.ask("c"));

    rerender(page(false, 0));
    rerender(page(false, 1));

    expect(screen.getByText("Ticked 1")).toBeInTheDocument();
    expect(document.body).toHaveFocus();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("neighbour", () => {
  const controls = { current: new Map(["a", "b", "c"].map((key) => [key, document.createElement("button")])) };
  const fallback = document.createElement("p");

  it("names the next row's control, else the previous one's, else the fallback", () => {
    expect(neighbour(["a", "b", "c"], 1, controls, () => fallback)()).toBe(controls.current.get("c"));
    expect(neighbour(["a", "b", "c"], 2, controls, () => fallback)()).toBe(controls.current.get("b"));
    expect(neighbour(["a"], 0, controls, () => fallback)()).toBe(fallback);
  });

  it("looks the control up when focus moves, not when it is asked", () => {
    const later = { current: new Map<string, HTMLElement>() };
    const target = neighbour(["a", "b"], 0, later, () => fallback);
    const drawn = document.createElement("button");
    later.current.set("b", drawn);

    expect(target()).toBe(drawn);
  });
});

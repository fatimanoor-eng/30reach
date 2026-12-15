import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BottomSheet } from "./BottomSheet";
import { Dialog } from "./Dialog";
import { Drawer } from "./Drawer";

const props = {
  title: "Remove Found?",
  description: "Found's saved posts will disappear from the dashboards.",
};

describe.each([
  ["Dialog", Dialog],
  ["BottomSheet", BottomSheet],
])("%s", (_name, Modal) => {
  it("opens as a modal dialog labelled by its title", () => {
    render(<Modal open onClose={() => {}} {...props} />);
    const dialog = screen.getByRole("dialog", { name: "Remove Found?" });
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAccessibleDescription(props.description);
  });

  it("closes on Esc, Cancel and a backdrop click", () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} {...props} />);
    const dialog = screen.getByRole("dialog");

    fireEvent(dialog, new Event("cancel", { cancelable: true })); // what Esc fires
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.pointerDown(dialog); // a press on the backdrop (target = <dialog> itself)…
    fireEvent.click(dialog); // …and its click
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("Overnight 1.3: a click that didn't start on the backdrop doesn't close it", () => {
    // The tap that opened it (a note placed on pointer-up) is followed by its click, on the new backdrop.
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} {...props} />);
    fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("runs the primary action", () => {
    const onClick = vi.fn();
    render(
      <Modal
        open
        onClose={() => {}}
        {...props}
        primary={{ label: "Remove Found", variant: "danger", onClick }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove Found" }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("close X (3 Dec): every drawer and sheet", () => {
  it("BottomSheet: an X named Close, top right, that closes it", () => {
    const onClose = vi.fn();
    render(<BottomSheet open onClose={onClose} {...props} cancelLabel={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("Drawer: always an X named Close, also with a back label (it used to hide on phones)", () => {
    const onClose = vi.fn();
    render(
      <Drawer open onClose={onClose} title="Versions" backLabel="Post">
        <p>Body</p>
      </Drawer>,
    );
    const close = screen.getByRole("button", { name: "Close" });
    expect(close).not.toHaveClass("hidden");
    expect(close.querySelector("svg")).not.toBeNull(); // the icon, not a text character
    fireEvent.click(close);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true })); // Esc
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandSelectionProvider } from "../lib/BrandSelectionProvider";
import { sampleBrands } from "../lib/sample-data";
import { BrandPills } from "./BrandPills";

function setup() {
  render(
    <BrandSelectionProvider>
      <BrandPills brands={sampleBrands} />
    </BrandSelectionProvider>,
  );
  return (name: string) => screen.getByRole("button", { name: new RegExp(`^\\w*\\s*${name}$`) });
}

describe("BrandPills", () => {
  it("starts on All brands", () => {
    const pill = setup();
    expect(pill("All brands")).toHaveAttribute("aria-pressed", "true");
    expect(pill("Acme")).toHaveAttribute("aria-pressed", "false");
  });

  it("selects up to 3 brands, then blocks the rest", () => {
    const pill = setup();
    fireEvent.click(pill("Acme"));
    fireEvent.click(pill("Zo"));
    fireEvent.click(pill("Bloom"));
    expect(pill("All brands")).toHaveAttribute("aria-pressed", "false");
    expect(pill("Northwind")).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(pill("Northwind"));
    expect(pill("Northwind")).toHaveAttribute("aria-pressed", "false");
  });

  it("Clear and All brands reset the selection", () => {
    const pill = setup();
    fireEvent.click(pill("Acme"));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(pill("All brands")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Clear" })).not.toBeInTheDocument();
  });

  it("drops a selected brand that was deleted, freeing its compare slot (audit 1 Dec)", () => {
    const ids = sampleBrands.map((b) => b.id);
    const ui = (known: string[]) => (
      <BrandSelectionProvider knownIds={known}>
        <BrandPills brands={sampleBrands.filter((b) => known.includes(b.id))} />
      </BrandSelectionProvider>
    );
    const { rerender } = render(ui(ids));
    const pill = (name: string) =>
      screen.getByRole("button", { name: new RegExp(`^\\w*\\s*${name}$`) });
    fireEvent.click(pill("Acme"));
    fireEvent.click(pill("Zo"));
    fireEvent.click(pill("Bloom"));
    rerender(ui(ids.filter((id) => id !== "zo")));
    expect(pill("Northwind")).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(pill("Northwind"));
    expect(pill("Northwind")).toHaveAttribute("aria-pressed", "true");
  });
});

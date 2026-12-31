import { expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { FileDropzone } from "@/components/ui/file-dropzone";

const json = (name = "backup.json") =>
  new File(["{}"], name, { type: "application/json" });
const image = () => new File(["x"], "photo.png", { type: "image/png" });

async function dropzone(props: { multiple?: boolean; disabled?: boolean }) {
  const onSelect = vi.fn<(files: File[]) => void>();
  await render(
    <>
      <label htmlFor="files">Import</label>
      <FileDropzone
        id="files"
        accept=".json,application/json"
        maxBytes={1024}
        hint="JSON · Up to 1 KiB"
        onSelect={onSelect}
        {...props}
      />
    </>,
  );
  const input = page.getByLabelText("Import");
  const zone = input.element().parentElement!;
  return { input, zone, onSelect };
}

/** Dispatch a file drag and report whether the page handled it. */
function drag(target: EventTarget, type: string, files: File[]) {
  const dataTransfer = new DataTransfer();
  for (const file of files) dataTransfer.items.add(file);
  const event = new DragEvent(type, {
    bubbles: true,
    cancelable: true,
    dataTransfer,
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

it("highlights a usable drag and passes the dropped file on", async () => {
  const { zone, onSelect } = await dropzone({});
  const file = json();
  drag(zone, "dragover", [file]);
  await expect.poll(() => zone.dataset.state).toBe("accept");
  drag(zone, "drop", [file]);
  await expect.poll(() => zone.dataset.state).toBe("idle");
  expect(onSelect.mock.calls.map(([files]) => files[0].name)).toEqual([
    "backup.json",
  ]);
});

it("marks an unusable drag and explains the rejected drop until a valid choice", async () => {
  const { input, zone, onSelect } = await dropzone({});
  drag(zone, "dragover", [image()]);
  await expect.poll(() => zone.dataset.state).toBe("reject");
  drag(zone, "drop", [image()]);
  await expect.element(page.getByRole("alert")).toHaveTextContent("photo.png");
  await expect.element(input).toHaveAttribute("aria-invalid", "true");
  drag(zone, "drop", [json("a.json"), json("b.json")]);
  await expect.element(page.getByRole("alert")).toHaveTextContent("one file");
  expect(onSelect).not.toHaveBeenCalled();
  await input.upload(json());
  await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
  expect(onSelect).toHaveBeenCalledOnce();
});

it("keeps the valid files of a mixed selection when several are allowed", async () => {
  const { zone, onSelect } = await dropzone({ multiple: true });
  drag(zone, "drop", [json("a.json"), image(), json("b.json")]);
  await expect.element(page.getByRole("alert")).toHaveTextContent("photo.png");
  expect(onSelect.mock.calls[0][0].map(({ name }) => name)).toEqual([
    "a.json",
    "b.json",
  ]);
});

it("is reachable by keyboard and accepts the same file twice", async () => {
  const { input, onSelect } = await dropzone({});
  await userEvent.tab();
  await expect.element(input).toHaveFocus();
  await input.upload(json());
  await input.upload(json());
  expect(onSelect).toHaveBeenCalledTimes(2);
});

it("ignores drops while disabled, and never lets a stray file replace the page", async () => {
  const { zone, onSelect } = await dropzone({ disabled: true });
  expect(drag(zone, "drop", [json()])).toBe(true);
  expect(drag(document.body, "dragover", [json()])).toBe(true);
  expect(drag(document.body, "drop", [json()])).toBe(true);
  expect(onSelect).not.toHaveBeenCalled();
});

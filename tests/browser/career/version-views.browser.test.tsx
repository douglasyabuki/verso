import "pdfjs-dist/web/pdf_viewer.css";

import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { resumePdfBase } from "@/lib/career/pdf-filename";
import { VERSION_BLOCKED, VERSION_EMPTY } from "@/lib/career/versions";
import { CareerStorage } from "@/stores/career/persistence";
import { previewPdf } from "@/tests/fixtures/pdf";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import {
  controllerOwner,
  prepareVersion,
  request,
  setupCareerTests,
  storage,
} from "@/tests/support/browser/career";

vi.mock("@/components/output/lazy-pdf-preview", async () => ({
  default: (await import("@/components/output/pdf-preview")).default,
}));

setupCareerTests();
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Three versions a minute apart; the second changes the name and the third adds a link. */
async function seed() {
  const { document, resume, section } = showcaseWorkspace();
  resume.name = `Portfolio ${"with a long name ".repeat(6)}`;
  const [entry] = section.entries;
  resume.selection[0].linkIds = [entry.links[0].id];
  const owner = await storage();
  await owner.load(document);
  const save = async (scope: string, baseline: unknown, values: unknown) => {
    const edit = request(await owner.load(), scope, baseline, values);
    await owner.prepare(edit);
    await owner.commit(edit.id);
  };
  const ids: string[] = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  for (const minute of [1, 2, 3]) {
    if (minute === 2)
      await save(
        `resume-wording/${resume.id}`,
        {},
        { [document.profile.fields[0].id]: "Ana Souza" },
      );
    if (minute === 3)
      await save(`selection/${resume.id}`, resume.selection, [
        {
          ...resume.selection[0],
          linkIds: entry.links.map(({ id }) => id),
        },
      ]);
    vi.setSystemTime(new Date(2026, 11, 20, 9, minute, 0));
    const version = await prepareVersion(
      await owner.load(),
      resume.id,
      `version ${minute}`,
      minute === 3 ? 1 : 3,
    );
    await owner.captureVersion(version);
    ids.push(version.request.operationId);
  }
  vi.useRealTimers();
  return { owner, ids, resume, save, document };
}

const labels = [1, 2, 3].map((minute) =>
  new Date(2026, 11, 20, 9, minute).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  }),
);

async function open(destination: string) {
  const controller = await controllerOwner();
  window.history.replaceState(null, "", `?scope=${destination}`);
  await render(<CareerWorkspace controller={controller} />);
  return controller;
}

const previewDialog = () => page.getByRole("dialog", { name: "Preview PDF" });
const versionMenu = (label: string) =>
  page.getByRole("button", { name: `Actions for version from ${label}` });
const previewAction = () =>
  page.getByRole("menuitem", { name: "Preview PDF", exact: true });

async function previewVersion(label: string) {
  await versionMenu(label).click();
  await previewAction().click();
}

it("previews the exact stored guest PDF with desktop and narrow keyboard controls", async () => {
  await page.viewport(1440, 900);
  const { owner, resume, save } = await seed();
  const current = (await owner.load()).document.resumes.find(
    ({ id }) => id === resume.id,
  )!;
  await save(
    `selection/${resume.id}`,
    current.selection,
    current.selection.map((section) => ({ ...section, hidden: true })),
  );
  const created = vi.spyOn(URL, "createObjectURL");
  const revoked = vi.spyOn(URL, "revokeObjectURL");
  const terminated = vi.spyOn(Worker.prototype, "terminate");
  await open(`resume-versions/${resume.id}`);
  const location = window.location.href;
  await expect.element(createButton()).toBeDisabled();

  await expect.element(versionMenu(labels[0])).toBeVisible();
  (versionMenu(labels[0]).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(previewAction()).toBeVisible();
  expect(previewAction().element().nextElementSibling?.textContent).toBe(
    "Download PDF",
  );
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await expect.element(previewAction()).toHaveFocus();
  await userEvent.keyboard("{Enter}");

  const dialog = previewDialog();
  await expect.element(dialog.getByRole("heading")).toHaveFocus();
  expect(dialog.element().querySelector("time")?.textContent).toBe(labels[0]);
  const number = dialog.getByRole("textbox", { name: "PDF page number" });
  await expect.element(number).toBeEnabled();
  const blobIndex = created.mock.calls.findIndex(
    ([blob]) => blob instanceof Blob && blob.type === "application/pdf",
  );
  const blob = created.mock.calls[blobIndex][0] as Blob;
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(
    previewPdf("version 1", 3),
  );
  const url = created.mock.results[blobIndex].value;
  expect(window.location.href).toBe(location);
  await expect
    .poll(
      () =>
        dialog
          .getByRole("region", { name: "PDF document pages" })
          .element()
          .querySelector("canvas")?.width ?? 0,
    )
    .toBeGreaterThan(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(versionMenu(labels[0])).toHaveFocus();
  expect(revoked).toHaveBeenCalledWith(url);

  await page.viewport(390, 844);
  await previewVersion(labels[0]);
  await expect.element(dialog.getByRole("heading")).toHaveFocus();
  const bounds = dialog.element().getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(390);
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await userEvent.keyboard("{Tab}");
  await expect.element(close).toHaveFocus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  // The focus guard returns focus to the dialog on the next animation frame.
  await expect
    .poll(() => dialog.element().contains(document.activeElement))
    .toBe(true);
  await expect.element(number).toBeEnabled();
  await number.fill("2");
  await userEvent.keyboard("{Enter}");
  await expect.element(number).toHaveValue("2");
  const zoom = dialog.getByRole("textbox", { name: "PDF zoom" });
  await zoom.fill("150");
  await userEvent.keyboard("{Enter}");
  await expect.element(zoom).toHaveValue("150%");
  const pages = dialog.getByRole("region", { name: "PDF document pages" });
  expect(pages.element().scrollWidth).toBeGreaterThan(
    pages.element().clientWidth,
  );
  (pages.element() as HTMLElement).focus();
  const scrollTop = pages.element().scrollTop;
  await userEvent.keyboard("{PageDown}");
  await expect.poll(() => pages.element().scrollTop).toBeGreaterThan(scrollTop);
  const workerTerminations = terminated.mock.calls.length;
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(versionMenu(labels[0])).toHaveFocus();
  await expect
    .poll(() => terminated.mock.calls.length)
    .toBeGreaterThan(workerTerminations);

  await previewVersion(labels[2]);
  await expect.element(number).toBeEnabled();
  await expect.element(number).toHaveValue("1");
  await expect.element(dialog.getByText("/ 1", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Fit page", exact: true }).click();
  await expect
    .element(dialog.getByRole("button", { name: "Fit page", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
});

it.each(["Escape", "workspace replacement"])(
  "ignores a pending PDF read after closing by %s",
  async (reason) => {
    await page.viewport(390, 844);
    const { owner, resume, document } = await seed();
    const controller = await open(`resume-versions/${resume.id}`);
    const pending = Promise.withResolvers<Blob>();
    const artifact = vi.spyOn(controller, "versionPart");
    const read = vi
      .spyOn(CareerStorage.prototype, "versionPart")
      .mockImplementationOnce(() => pending.promise);
    const created = vi.spyOn(URL, "createObjectURL");
    await previewVersion(labels[0]);
    const dialog = previewDialog();
    await expect
      .element(dialog.getByText("Loading version PDF…"))
      .toBeVisible();
    await expect.poll(() => read.mock.calls.length).toBe(1);

    if (reason === "Escape") await userEvent.keyboard("{Escape}");
    else
      expect(
        await controller.replace(await owner.load(), document, "replace", {
          collections: await owner.collections(),
        }),
      ).toEqual({ ok: true });
    await expect.element(dialog).not.toBeInTheDocument();

    if (reason === "Escape") {
      await expect.element(versionMenu(labels[0])).toHaveFocus();
      await previewVersion(labels[2]);
      await expect
        .element(dialog.getByRole("textbox", { name: "PDF page number" }))
        .toBeEnabled();
    }
    const stale = new Blob([previewPdf("Late PDF")], {
      type: "application/pdf",
    });
    pending.resolve(stale);
    await artifact.mock.results[0].value;
    expect(created.mock.calls.some(([blob]) => blob === stale)).toBe(false);
    if (reason === "Escape") {
      expect(dialog.element().querySelector("time")?.textContent).toBe(
        labels[2],
      );
      await expect
        .element(dialog.getByText("/ 1", { exact: true }))
        .toBeVisible();
    } else await expect.element(dialog).not.toBeInTheDocument();
  },
);

it("retries failed reads and rendering, then reports a removed version", async () => {
  await page.viewport(390, 844);
  const { resume } = await seed();
  const controller = await open(`resume-versions/${resume.id}`);
  const invalid = new Blob(["Not a PDF"], { type: "application/pdf" });
  const created = vi.spyOn(URL, "createObjectURL");
  const revoked = vi.spyOn(URL, "revokeObjectURL");
  vi.spyOn(CareerStorage.prototype, "versionPart")
    .mockRejectedValueOnce(new Error("PDF read failed."))
    .mockResolvedValueOnce(invalid);

  await previewVersion(labels[2]);
  const dialog = previewDialog();
  const alert = dialog.getByRole("alert");
  const retry = dialog.getByRole("button", { name: "Retry PDF" });
  await expect.element(alert).toHaveTextContent(/PDF read failed/);
  await retry.click();
  await expect
    .element(alert)
    .toHaveTextContent(/stored PDF could not be opened/);
  const invalidIndex = created.mock.calls.findIndex(
    ([blob]) => blob === invalid,
  );
  expect(revoked).toHaveBeenCalledWith(
    created.mock.results[invalidIndex].value,
  );
  await retry.click();
  await expect
    .element(dialog.getByRole("textbox", { name: "PDF page number" }))
    .toBeEnabled();

  await controller.deleteVersion(controller.getSnapshot().versions![0]);
  await expect
    .element(alert)
    .toHaveTextContent("This version is no longer available.");
  await expect.element(retry).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("heading", { name: "Versions", exact: true }))
    .toHaveFocus();
});

it("lists versions newest first and moves focus to the next row after deleting one", async () => {
  await page.viewport(390, 844);
  const { owner, resume } = await seed();
  await open(`resume-versions/${resume.id}`);
  const list = page.getByRole("list", { name: "Versions", exact: true });
  await expect.element(list).toBeVisible();
  const rows = () =>
    [...list.element().querySelectorAll("time")].map(
      (time) => time.textContent,
    );
  expect(rows()).toEqual([...labels].reverse());
  const menu = (label: string) =>
    list.getByRole("button", {
      name: `Actions for version from ${label}`,
      exact: true,
    });
  for (const label of labels) {
    const { left, right } = menu(label).element().getBoundingClientRect();
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(390);
  }
  const remove = async (label: string) => {
    await menu(label).click();
    await page.getByRole("menuitem", { name: "Delete version" }).click();
  };
  const dialog = page.getByRole("alertdialog", { name: "Delete version?" });

  await remove(labels[2]);
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(menu(labels[2])).toHaveFocus();
  expect(await owner.listVersions()).toHaveLength(3);

  for (const [label, next] of [
    [labels[2], menu(labels[1])],
    [labels[1], menu(labels[0])],
    [
      labels[0],
      page.getByRole("heading", { name: "Versions", exact: true, level: 2 }),
    ],
  ] as const) {
    await remove(label);
    await dialog.getByRole("button", { name: "Delete version" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(next).toHaveFocus();
  }
  await expect.element(page.getByText("No versions yet")).toBeVisible();
  expect(await owner.listVersions()).toEqual([]);
});

it("summarizes versions on Overview and lists them in the Versions view", async () => {
  await page.viewport(1440, 900);
  const { resume } = await seed();
  await open(`resume-overview/${resume.id}`);
  const value = (term: string) =>
    [...document.querySelectorAll("dt")].find((dt) => dt.textContent === term)
      ?.nextElementSibling?.textContent;
  await expect.poll(() => value("Versions")).toBe("3");
  expect(value("Latest version")).toBe(labels[2]);
  const list = page.getByRole("list", { name: "Versions", exact: true });
  expect(list.query()).toBeNull();

  await page.getByRole("tab", { name: "Versions", exact: true }).click();
  expect(window.location.pathname + window.location.search).toMatch(
    new RegExp(`resume-versions/${resume.id}$`),
  );
  await expect.element(list).toBeVisible();
  await expect
    .element(page.getByRole("tab", { name: "Versions", exact: true }))
    .toHaveAttribute("aria-selected", "true");
});

it("shows that a resume has no versions yet on Overview", async () => {
  const { document: workspace, resume } = showcaseWorkspace();
  await (await storage()).load(workspace);
  await open(`resume-overview/${resume.id}`);
  const value = (term: string) =>
    [...document.querySelectorAll("dt")].find((dt) => dt.textContent === term)
      ?.nextElementSibling?.textContent;
  await expect.poll(() => value("Versions")).toBe("0");
  expect(value("Latest version")).toBe("None yet");
});

it("compares the selected version with its nearest older one and keeps each PDF's page", async () => {
  await page.viewport(1500, 900);
  const created = vi.spyOn(URL, "createObjectURL");
  const revoked = vi.spyOn(URL, "revokeObjectURL");
  const { ids, resume } = await seed();
  await open(`version-compare/${resume.id}/${ids[1]}`);
  const [left, right] = ["Left version", "Right version"].map((name) =>
    page.getByRole("combobox", { name, exact: true }),
  );
  await expect.element(left).toHaveTextContent(labels[0]);
  await expect.element(right).toHaveTextContent(labels[1]);
  const main = page.getByRole("tabpanel", { name: "Content", exact: true });
  await expect.element(main).toHaveTextContent("Ana Souza");
  await expect.element(main).toHaveTextContent("Wording source");

  const choose = async (side: typeof left, label: string) => {
    await side.click();
    await page.getByRole("option", { name: label, exact: true }).click();
  };
  // A link only in the newer version is an inclusion change.
  await choose(right, labels[2]);
  await choose(left, labels[1]);
  await expect.element(main).toHaveTextContent("Showcase");
  await page
    .getByRole("combobox", { name: "Change type", exact: true })
    .click();
  await page.getByRole("option", { name: "Inclusion", exact: true }).click();
  await expect.element(main).toHaveTextContent("Inclusion changed");
  await expect.element(main).toHaveTextContent("Excluded");

  created.mockClear();
  revoked.mockClear();
  await choose(left, labels[0]);
  await choose(right, labels[1]);
  await page.getByRole("tab", { name: "PDFs", exact: true }).click();
  const pane = (side: string, label: string) =>
    page.getByRole("region", { name: `${side} · ${label}`, exact: true });
  const number = (side: string, label: string) =>
    pane(side, label).getByRole("textbox", {
      name: `${side} PDF page number`,
      exact: true,
    });
  await expect.element(number("Left", labels[0])).toHaveValue("1");
  await expect.element(number("Right", labels[1])).toHaveValue("1");
  await pane("Right", labels[1])
    .getByRole("button", { name: "Next page" })
    .click();
  await expect.element(number("Right", labels[1])).toHaveValue("2");

  // Choosing the opposite version swaps; positions follow their versions.
  await choose(left, labels[1]);
  await expect.element(number("Left", labels[1])).toHaveValue("2");
  await expect.element(number("Right", labels[0])).toHaveValue("1");

  await page.getByRole("tab", { name: "Content", exact: true }).click();
  const pdfUrls = () =>
    created.mock.results
      .filter(
        (_, index) =>
          (created.mock.calls[index][0] as Blob).type === "application/pdf",
      )
      .map(({ value }) => value as string);
  expect(pdfUrls().length).toBeGreaterThanOrEqual(2);
  await expect
    .poll(() =>
      pdfUrls().filter((url) => !revoked.mock.calls.some(([it]) => it === url)),
    )
    .toEqual([]);

  await page.viewport(700, 900);
  await page.getByRole("tab", { name: "PDFs", exact: true }).click();
  await page
    .getByRole("group", { name: "Version PDF to show" })
    .getByRole("button", { name: new RegExp(`Left · ${labels[1]}`) })
    .click();
  await expect.element(number("Left", labels[1])).toHaveValue("2");
});

it("explains a deep link to a version that is gone and keeps the resume reachable", async () => {
  const { resume } = await seed();
  await open(`version-compare/${resume.id}/${crypto.randomUUID()}`);
  await expect.element(page.getByText("Version unavailable")).toBeVisible();
  await page.getByRole("button", { name: "Back to versions" }).click();
  await expect
    .element(page.getByRole("list", { name: "Versions", exact: true }))
    .toBeVisible();
});

it("compares a version with the current saved resume from its row menu", async () => {
  await page.viewport(1500, 900);
  const { ids, resume, save, document } = await seed();
  const fullName = document.profile.fields[0].id;
  await save(
    `resume-wording/${resume.id}`,
    { [fullName]: "Ana Souza" },
    { [fullName]: "Ana Current" },
  );
  await open(`resume-versions/${resume.id}`);
  await page
    .getByRole("button", { name: `Actions for version from ${labels[0]}` })
    .click();
  await page
    .getByRole("menuitem", { name: "Compare with current saved resume" })
    .click();
  expect(
    new URL(window.location.href).pathname + window.location.search,
  ).toMatch(new RegExp(`version-compare/${resume.id}/${ids[0]}/current`));
  const [left, right] = ["Left version", "Right version"].map((name) =>
    page.getByRole("combobox", { name, exact: true }),
  );
  await expect.element(left).toHaveTextContent(labels[0]);
  await expect.element(right).toHaveTextContent("Current saved resume");
  const main = page.getByRole("tabpanel", { name: "Content", exact: true });
  await expect.element(main).toHaveTextContent("Ana Current");
  await expect
    .element(page.getByText(/resume as it is saved now/))
    .toBeVisible();

  // Any version can be paired with the current saved resume, on either side.
  await left.click();
  await page.getByRole("option", { name: labels[2], exact: true }).click();
  await expect.element(right).toHaveTextContent("Current saved resume");
  await right.click();
  await page.getByRole("option", { name: labels[1], exact: true }).click();
  await expect.element(right).toHaveTextContent(labels[1]);
  await right.click();
  await page
    .getByRole("option", { name: "Current saved resume", exact: true })
    .click();

  await page.getByRole("tab", { name: "PDFs", exact: true }).click();
  await expect
    .element(
      page.getByRole("region", { name: `Left · ${labels[2]}`, exact: true }),
    )
    .toBeVisible();
  const current = page.getByRole("region", {
    name: "Right · Current saved resume",
    exact: true,
  });
  await expect
    .element(current.getByRole("status").first())
    .toHaveTextContent(/Preparing saved PDF|PDF ready/);
});

it("compares a single version with the current saved resume", async () => {
  const { document, resume } = showcaseWorkspace();
  const owner = await storage();
  await owner.load(document);
  const version = await prepareVersion(await owner.load(), resume.id, "only");
  await owner.captureVersion(version);
  await open(`version-compare/${resume.id}/${version.request.operationId}`);
  await expect
    .element(page.getByRole("combobox", { name: "Right version", exact: true }))
    .toHaveTextContent("Current saved resume");
});

const createButton = () => page.getByRole("button", { name: "Create version" });

/** Whether Create version is the Versions card's header action. */
const inVersionsHeader = () =>
  page
    .getByRole("heading", { name: "Versions", exact: true, level: 2 })
    .element()
    .closest('[data-slot="card"]')
    ?.querySelector('[data-slot="card-header"] [data-slot="card-action"]')
    ?.contains(createButton().element());

it("keeps Create version as the Versions card's header action with or without versions", async () => {
  await page.viewport(1440, 900);
  const { resume } = await seed();
  await open(`resume-versions/${resume.id}`);
  await expect.element(createButton()).toBeEnabled();
  expect(inVersionsHeader()).toBe(true);
});

it("offers Create version only from the header when the list is empty", async () => {
  await page.viewport(390, 844);
  const { document, resume } = showcaseWorkspace();
  await (await storage()).load(document);
  await open(`resume-versions/${resume.id}`);
  await expect.element(page.getByText("No versions yet")).toBeVisible();
  expect(createButton().elements()).toHaveLength(1);
  expect(inVersionsHeader()).toBe(true);
  await expect.element(createButton()).toBeEnabled();
});

it.each([
  [
    "nothing is selected in Content & order",
    VERSION_EMPTY,
    (workspace: ReturnType<typeof showcaseWorkspace>) => {
      for (const section of workspace.resume.selection) section.hidden = true;
    },
  ],
  [
    "the saved PDF has blocking issues",
    VERSION_BLOCKED,
    (workspace: ReturnType<typeof showcaseWorkspace>) => {
      workspace.document.profile.fields[0].wording = {};
    },
  ],
])(
  "disables Create version and says why when %s",
  async (_case, reason, change) => {
    const workspace = showcaseWorkspace();
    change(workspace);
    const owner = await storage();
    await owner.load(workspace.document);
    await open(`resume-versions/${workspace.resume.id}`);
    const create = createButton();
    await expect.element(create).toBeDisabled();
    await expect.element(create).toHaveAccessibleDescription(reason);
    await expect.element(page.getByText(reason, { exact: true })).toBeVisible();
  },
);

it("downloads a version under its captured name from the menu and preview, with the current date setting", async () => {
  await page.viewport(1440, 900);
  const { owner, ids, resume, document } = await seed();
  // The first version predates filenames and falls back to its frozen names.
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("verso-local");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const { collectionId } = await owner.load();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction("versions", "readwrite");
    const store = tx.objectStore("versions");
    const key = [collectionId!, ids[0]];
    const read = store.get(key);
    read.onsuccess = () => {
      const { pdfBaseFilename, ...older } = read.result;
      expect(pdfBaseFilename).toBeTruthy();
      store.put(older, key);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  database.close();
  const captured = resumePdfBase(document, resume);
  const downloads: { name: string; blob: Blob }[] = [];
  const blobs = new Map<string, Blob>();
  const create = URL.createObjectURL.bind(URL);
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    const url = create(blob);
    blobs.set(url, blob as Blob);
    return url;
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ name: this.download, blob: blobs.get(this.href)! });
  });
  const controller = await open(`resume-versions/${resume.id}`);
  const scope = `resume-details/${resume.id}`;
  const details = { name: "Renamed later", color: "rose" };
  const profile = structuredClone(document.profile);
  profile.fields[0].wording["en-US"] = "Someone Else";
  expect(await controller.command("profile", profile)).toBe(true);

  const check = async (minute: number, expected: string) => {
    const label = labels[minute - 1];
    downloads.length = 0;
    await versionMenu(label).click();
    await page
      .getByRole("menuitem", { name: "Download PDF", exact: true })
      .click();
    await expect.poll(() => downloads.length).toBe(1);
    expect(downloads[0].name).toBe(expected);
    expect(new Uint8Array(await downloads[0].blob.arrayBuffer())).toEqual(
      previewPdf(`version ${minute}`, minute === 3 ? 1 : 3),
    );
    await previewVersion(label);
    const dialog = previewDialog();
    await expect
      .element(dialog.getByRole("textbox", { name: "PDF page number" }))
      .toBeEnabled();
    await dialog.getByRole("button", { name: "PDF actions" }).click();
    const item = page.getByRole("menuitem", {
      name: "Download PDF",
      exact: true,
    });
    await expect.element(item).toHaveAttribute("download", expected);
    await userEvent.keyboard("{Escape}");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  };
  for (const appendVersionCaptureDate of [false, true, false]) {
    expect(
      await controller.command(scope, { ...details, appendVersionCaptureDate }),
    ).toBe(true);
    const rows = await owner.listVersions();
    for (const minute of [1, 3]) {
      const { capturedAt } = rows.find(
        ({ versionId }) => versionId === ids[minute - 1],
      )!;
      const date = appendVersionCaptureDate
        ? `-${capturedAt.slice(0, 10)}`
        : "";
      await check(minute, `${captured}${date}.pdf`);
    }
  }
});

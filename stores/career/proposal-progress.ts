import {
  type CareerProposal,
  type CareerProposalIds,
  careerProposalIds,
  type ParsedCareerChange,
  readCareerProposal,
} from "@/lib/career/career-update-proposal";
import { canonicalJson } from "@/lib/career/output";
import type { RichText } from "@/lib/career/wording";
import type { CareerController } from "@/stores/career/controller";

/** Review progress of one Career details proposal, stored apart from drafts and saved content. */
export type CareerProposalWork = {
  /** Handoff and proposal IDs, so a corrected proposal replaces the earlier one. */
  id: string;
  workspaceId: string;
  generation: number;
  source: string;
  addedAt: string;
  /** Suggestions received from a connected AI app. */
  received?: { id: string; number: number; appName: string };
  selected: string[];
  skipped: string[];
  edits: Record<string, RichText>;
  accepted: Record<string, string | true>;
  /** Unsaved Career update made from this proposal, with the changes in each record. */
  staged?: { draftId: string; changes: Record<string, string[]> };
  /** Changes included in a confirmed Save. */
  saved: string[];
};

export type CareerProposalItem = {
  work: CareerProposalWork;
  proposal: CareerProposal;
  ids: CareerProposalIds;
};

type State = {
  /** Newest first. */
  items: CareerProposalItem[];
  loaded: boolean;
  /** False when progress exists only in this tab. */
  stored: boolean;
};

const EMPTY: State = { items: [], loaded: false, stored: true };

/** Read a proposal and derive its record IDs for one workspace.
 * @param work Stored progress.
 * @returns The usable item, or null when its text can no longer be read.
 * @example await prepare(work)
 */
async function prepare(
  work: CareerProposalWork,
): Promise<CareerProposalItem | null> {
  const proposal = readCareerProposal(work.source);
  return typeof proposal === "string"
    ? null
    : {
        work,
        proposal,
        ids: await careerProposalIds(work.workspaceId, proposal),
      };
}

/** Keep the user's choices for changes that a corrected proposal left unchanged.
 * @param previous Progress on the earlier version.
 * @param next Corrected proposal.
 * @returns Choices for changes whose content is identical.
 * @example carryOver(existing, proposal).selected
 */
function carryOver(
  { work, proposal }: CareerProposalItem,
  next: CareerProposal,
): Pick<
  CareerProposalWork,
  "selected" | "skipped" | "edits" | "accepted" | "saved" | "staged"
> {
  const content = (changes: ParsedCareerChange[]) =>
    new Map(changes.map((item) => [item.id, canonicalJson(item)]));
  const [before, after] = [content(proposal.changes), content(next.changes)];
  const same = (id: string) =>
    before.has(id) && before.get(id) === after.get(id);
  const pick = <T>(values: Record<string, T>) =>
    Object.fromEntries(Object.entries(values).filter(([id]) => same(id)));
  return {
    selected: work.selected.filter(same),
    skipped: work.skipped.filter(same),
    edits: pick(work.edits),
    accepted: pick(work.accepted),
    saved: work.saved.filter(same),
    ...(work.staged && {
      staged: {
        draftId: work.staged.draftId,
        changes: Object.fromEntries(
          Object.entries(work.staged.changes).map(([scope, ids]) => [
            scope,
            ids.filter(same),
          ]),
        ),
      },
    }),
  };
}

/** Own the review progress of Career details proposals in one workspace.
 * It never changes saved content. Preparing an update goes through the controller.
 * @param controller Owner of the workspace and its storage.
 * @example const progress = new ProposalProgress(controller); progress.start()
 */
export class ProposalProgress {
  private state = EMPTY;
  private listeners = new Set<() => void>();
  private identity = "";
  private writes: Promise<void> = Promise.resolve();
  private stops: (() => void)[] = [];
  private savedListeners = new Set<(work: CareerProposalWork) => void>();

  constructor(private readonly controller: CareerController) {}

  /** Follow the controller until `stop`; loads the progress of each workspace it opens.
   * @returns {() => void} Cleanup for the owning component.
   * @example useEffect(() => progress.start(), [progress])
   */
  start(): () => void {
    this.stops = [
      this.controller.subscribe(() => void this.follow()),
      this.controller.onSaved((draftId) => this.complete(draftId)),
    ];
    void this.follow();
    return () => {
      this.stops.forEach((stop) => stop());
      this.stops = [];
    };
  }

  /** Subscribe to changes.
   * @param listener Called after each change.
   * @returns {() => void} Unsubscribe.
   * @example useSyncExternalStore(progress.subscribe, progress.getSnapshot)
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Read the current state.
   * @returns {State} Stable until the next change.
   * @example progress.getSnapshot().items.length
   */
  getSnapshot = (): State => this.state;

  /** Observe suggestions included in a confirmed Save.
   * @param listener Receives the updated progress.
   * @returns {() => void} Unsubscribe.
   * @example progress.onCompleted(({ received }) => markHandled(received))
   */
  onCompleted(listener: (work: CareerProposalWork) => void): () => void {
    this.savedListeners.add(listener);
    return () => this.savedListeners.delete(listener);
  }

  private publish(change: Partial<State>): void {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  /** Load the progress of the open workspace once per workspace and generation. */
  private async follow(): Promise<void> {
    const { head } = this.controller.getSnapshot();
    if (!head) return;
    const identity = `${head.workspaceId}/${head.generation}`;
    if (identity === this.identity) return;
    this.identity = identity;
    this.publish(EMPTY);
    let works: CareerProposalWork[] = [];
    let stored = true;
    try {
      works = await this.controller.proposalWork();
    } catch {
      stored = false;
    }
    const items = (await Promise.all(works.map(prepare))).filter(
      (item) => item !== null,
    );
    if (this.identity !== identity) return;
    // A proposal added while loading is newer than its stored copy.
    const added = this.state.items;
    const known = new Set(added.map(({ work }) => work.id));
    this.publish({
      items: [
        ...added,
        ...items
          .filter(({ work }) => !known.has(work.id))
          .sort((a, b) => b.work.addedAt.localeCompare(a.work.addedAt)),
      ],
      loaded: true,
      stored,
    });
  }

  /** Add a proposal, or replace the version with the same identity.
   * @param source Proposal JSON as pasted, read from a file, or received.
   * @param received Connected suggestions it came from.
   * @returns {Promise<string>} Its ID; throws an `Error` with a message for the user when it cannot be read.
   * @example const id = await progress.add(text)
   */
  async add(
    source: string,
    received?: CareerProposalWork["received"],
  ): Promise<string> {
    const { head } = this.controller.getSnapshot();
    if (!head) throw new Error("The workspace is not open.");
    const proposal = readCareerProposal(source);
    if (typeof proposal === "string") throw new Error(proposal);
    const id = `${proposal.handoffId}/${proposal.proposalId}`;
    const ids = await careerProposalIds(head.workspaceId, proposal);
    const existing = this.state.items.find(({ work }) => work.id === id);
    const work: CareerProposalWork = {
      id,
      workspaceId: head.workspaceId,
      generation: head.generation,
      source,
      addedAt: new Date().toISOString(),
      ...(received && { received }),
      ...(existing
        ? carryOver(existing, proposal)
        : { selected: [], skipped: [], edits: {}, accepted: {}, saved: [] }),
    };
    if (this.controller.getSnapshot().head?.generation !== head.generation)
      throw new Error("The workspace changed. Add the proposal again.");
    this.publish({
      items: [
        { work, proposal, ids },
        ...this.state.items.filter((item) => item.work.id !== id),
      ],
    });
    this.store(work);
    return id;
  }

  /** Change the user's choices for one proposal.
   * @param id Proposal ID from `add`.
   * @param change Returns the changed fields.
   * @returns {void} The change shows immediately and is stored afterwards.
   * @example progress.update(id, () => ({ selected: ["c1"] }))
   */
  update(
    id: string,
    change: (work: CareerProposalWork) => Partial<CareerProposalWork>,
  ): void {
    const item = this.state.items.find(({ work }) => work.id === id);
    if (!item) return;
    const work = { ...item.work, ...change(item.work) };
    this.publish({
      items: this.state.items.map((value) =>
        value === item ? { ...item, work } : value,
      ),
    });
    this.store(work);
  }

  /** Remove one proposal and its progress. Saved content and drafts stay.
   * @param id Proposal ID.
   * @returns {void} Removal shows immediately.
   * @example progress.remove(id)
   */
  remove(id: string): void {
    this.publish({
      items: this.state.items.filter(({ work }) => work.id !== id),
    });
    this.write(() => this.controller.removeProposalWork(id));
  }

  /** Wait for pending writes, for tests and page changes.
   * @returns {Promise<void>} Completion of every queued write.
   * @example await progress.settled()
   */
  settled(): Promise<void> {
    return this.writes;
  }

  private store(work: CareerProposalWork): void {
    this.write(() => this.controller.saveProposalWork(work));
  }

  private write(task: () => Promise<void>): void {
    this.writes = this.writes.then(task).then(
      () => {
        if (!this.state.stored) this.publish({ stored: true });
      },
      () => this.publish({ stored: false }),
    );
  }

  /** Record which changes a confirmed Save included.
   * Removing a record from the update also removes its changes from `staged`.
   * @param draftId Saved draft.
   */
  private complete(draftId: string): void {
    for (const { work } of this.state.items) {
      if (work.staged?.draftId !== draftId) continue;
      const { changes } = work.staged;
      const saved = [
        ...new Set([...work.saved, ...Object.values(changes).flat()]),
      ];
      this.update(work.id, () => ({
        staged: undefined,
        saved,
        selected: work.selected.filter((id) => !saved.includes(id)),
      }));
      const next = this.state.items.find((item) => item.work.id === work.id);
      if (next) this.savedListeners.forEach((listener) => listener(next.work));
    }
  }
}

import type { PreviewResumeScope } from "@/lib/career/model";
import type { ResumeOutputIssue } from "@/types-and-constants/career";
import type { KeepOverflow } from "@/types-and-constants/renderer";

export type PreviewRequest = {
  id: number;
  resumeId: string;
  revision: number;
  /** Report readiness, and reuse `reuse.saved` if it still matches, without compiling. */
  inspect: boolean;
  draft: { scope: PreviewResumeScope; id: string; version: number } | null;
  reuse: { saved?: string; draft?: string };
};

export type PreviewWorkerInput =
  | { kind: "begin"; id: number }
  | {
      kind: "pieces";
      id: number;
      pieces: [key: string, text: string | null, append?: boolean][];
    }
  | { kind: "run"; request: PreviewRequest }
  | { kind: "supersede"; id: number };

export type PreviewWorkerResult = {
  id: number;
  fingerprint: string;
  targetPages: number;
  template: string;
  bytes?: Uint8Array;
  /** Kept blocks that broke because they are taller than a page; sent with
   * `bytes` (a reused result keeps the reused PDF's list). */
  keepOverflow?: KeepOverflow[];
  reuse?: "saved" | "draft";
};

export type PreviewWorkerOutput =
  | { kind: "ack" | "obsolete" | "inspected"; id: number }
  | { kind: "ready"; result: PreviewWorkerResult }
  | { kind: "blocked"; id: number; issues: ResumeOutputIssue[] }
  | { kind: "failed"; id: number; message: string; log: string };

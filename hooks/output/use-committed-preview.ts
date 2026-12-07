"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { outputFingerprint } from "@/lib/career/output";
import { resolveResumeOutput } from "@/lib/career/render-input";
import type { CareerHead } from "@/stores/career/persistence";
import {
  PreviewCoordinator,
  type PreviewJob,
  previewKey,
  type PreviewState,
} from "@/stores/output/preview-coordinator";
import type { RendererJobSource } from "@/stores/output/renderer-compiler";
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import type { CareerResume } from "@/types-and-constants/career";
import {
  devicePreferenceDefaults,
  type DevicePreferences,
} from "@/types-and-constants/settings";

export type CommittedPreviewOptions = {
  head: CareerHead | null;
  preferences?: DevicePreferences;
  activeResumeId?: string;
  /** Keep the selected editor's committed PDF current while its pane is visible. */
  keepCurrent?: boolean;
  /** Resumes whose public link releases automatically; automatic refresh is forced on while one is previewed. */
  automaticResumeIds?: readonly string[];
};

export type CommittedPreview = {
  coordinator: PreviewCoordinator;
  state: PreviewState;
  head: CareerHead | null;
  active: CareerResume | undefined;
  /** Committed renderer request for the active resume, or empty when output is blocked. */
  source: string;
  sourceError: string;
  /** Key of the committed target; compare with output.key for staleness. */
  key: string;
  /** Effective automatic refresh for this view. */
  automaticRefresh: boolean;
  selectResume: (id: string) => void;
  refresh: () => void;
};

/** Own one workspace preview coordinator and keep it pointed at committed output.
 * Mount this above views that may hide the preview so the last PDF and any
 * in-flight compile survive hide/show and breakpoint changes. Visibility is
 * reported separately by the rendered view.
 * @param options Committed head, device preferences, selected resume, editor refresh policy, and automatic-release resumes.
 * @returns Coordinator snapshot, derived committed target, and refresh/select commands.
 * @example const preview = useCommittedPreview({ head: state.head, preferences: state.preferences });
 */
export function useCommittedPreview({
  head,
  preferences = devicePreferenceDefaults,
  activeResumeId,
  keepCurrent = false,
  automaticResumeIds,
}: CommittedPreviewOptions): CommittedPreview {
  const [coordinator] = useState(() => new PreviewCoordinator());
  const [resumeId, setResumeId] = useState("");
  const state = useSyncExternalStore(
    coordinator.subscribe,
    coordinator.getSnapshot,
    coordinator.getSnapshot,
  );
  const active =
    head?.document.resumes.find(
      (resume) => resume.id === (activeResumeId ?? resumeId),
    ) ?? head?.document.resumes[0];
  const { prepared, source, sourceError } = useMemo((): {
    prepared: (Omit<PreviewJob, "tag"> & { generation: number; resumeId: string; render: RendererJobSource }) | null;
    source: string;
    sourceError: string;
  } => {
    if (!head || !active) return { prepared: null, source: "", sourceError: "" };
    try {
      const resolved = resolveResumeOutput(
        head.document,
        active.id,
        head.revision,
      );
      if (!resolved.input) return { prepared: null, source: "", sourceError: "" };
      const render = {
        input: resolved.input,
        packs: resolved.packs,
      };
      const source = JSON.stringify(render);
      return {
        source,
        sourceError: "",
        prepared: {
          generation: head.generation,
          resumeId: active.id,
          render,
          source,
          revision: head.revision,
          resumeName: active.name,
          language: active.language,
          targetPages: active.layout.targetPages,
        },
      };
    } catch (error) {
      return { prepared: null, source: "", sourceError: String(error) };
    }
  }, [head, active]);
  const [hashed, setHashed] = useState<{ prepared: typeof prepared; job: PreviewJob | null; error?: string }>();
  useEffect(() => {
    if (!prepared) return;
    let current = true;
    const { generation, resumeId, render, ...rest } = prepared;
    void outputFingerprint(render.input, render.packs, rendererLock).then((fingerprint) => {
      if (current) setHashed({ prepared, job: { ...rest, tag: { generation, resumeId, fingerprint } } });
    }, (error: unknown) => {
      if (current) setHashed({ prepared, job: null, error: String(error) });
    });
    return () => { current = false; };
  }, [prepared]);
  const job = hashed?.prepared === prepared ? hashed?.job ?? null : null;
  const forced = Boolean(
    active &&
    !preferences.automaticRefresh &&
    automaticResumeIds?.includes(active.id),
  );
  const effective = useMemo(
    () => (forced ? { ...preferences, automaticRefresh: true } : preferences),
    [forced, preferences],
  );
  useEffect(() => {
    coordinator.setPreferences(effective);
    if (prepared && hashed?.prepared !== prepared) return;
    coordinator.setTarget(
      job,
      head && active
        ? { generation: head.generation, resumeId: active.id }
        : null,
      keepCurrent,
    );
  }, [coordinator, effective, job, head, active, keepCurrent, prepared, hashed]);
  useEffect(() => () => coordinator.dispose(), [coordinator]);
  return {
    coordinator,
    state,
    head,
    active,
    source,
    sourceError: sourceError || (hashed?.prepared === prepared ? hashed?.error ?? "" : ""),
    key: job ? previewKey(job.tag) : "",
    automaticRefresh: keepCurrent || effective.automaticRefresh,
    selectResume: setResumeId,
    refresh: () => coordinator.refresh(),
  };
}

"use client";

import { useLayoutEffect, useMemo, useState } from "react";

import {
  ComparisonView,
  useComparison,
} from "@/components/career/comparison-view";
import { ResumePdfComparison } from "@/components/career/resume-pdf-comparison";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { buildResumeComparison } from "@/lib/career/resume-comparison";
import type { CareerHead } from "@/stores/career/persistence";
import type { LivePreview } from "@/stores/output/live-preview";
import type {
  CareerResume,
  ResumeOutputTarget,
} from "@/types-and-constants/career";

const resumeSide = ({ id, name, language, color }: CareerResume) => ({
  id,
  label: `${name || "Untitled resume"} (${language})`,
  language,
  color,
});

export function ResumeComparison({
  head,
  initialLeftId,
  coordinator,
  onIssue,
}: {
  head: CareerHead;
  initialLeftId?: string;
  coordinator: LivePreview;
  onIssue: (target: ResumeOutputTarget) => void;
}) {
  const { document } = head;
  const [pair, setPair] = useState<[string?, string?]>([
    initialLeftId,
    undefined,
  ]);
  const left =
    document.resumes.find((resume) => resume.id === pair[0]) ??
    document.resumes[0];
  const right =
    document.resumes.find(
      (resume) => resume.id === pair[1] && resume.id !== left?.id,
    ) ?? document.resumes.find((resume) => resume.id !== left?.id);
  const leftId = left?.id;
  const rightId = right?.id;
  const comparison = useComparison(leftId, rightId);
  const { tab, wide, reading, setReading } = comparison;
  useLayoutEffect(() => () => coordinator.compare([], []), [coordinator]);
  const rightFirst = !wide && reading.mobileId === rightId;
  useLayoutEffect(() => {
    const ids = leftId && rightId ? [leftId, rightId] : [];
    const order = rightFirst ? [...ids].reverse() : ids;
    coordinator.compare(ids, tab === "pdfs" ? order : []);
  }, [coordinator, leftId, rightFirst, rightId, tab]);
  const groups = useMemo(
    () => (left && right ? buildResumeComparison(document, [left, right]) : []),
    [document, left, right],
  );
  if (!left || !right) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Two saved resumes needed</EmptyTitle>
          <EmptyDescription>
            Create or duplicate a second resume to compare saved content.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const resumes = [left, right] as const;
  return (
    <ComparisonView
      noun="resume"
      description="Comparing saved content."
      comparison={comparison}
      items={document.resumes.map(resumeSide)}
      pair={[resumeSide(left), resumeSide(right)]}
      onPair={setPair}
      groups={groups}
      pdfs={
        <ResumePdfComparison
          coordinator={coordinator}
          head={head}
          resumes={resumes}
          wide={wide}
          reading={reading}
          setReading={setReading}
          onIssue={onIssue}
        />
      }
    />
  );
}

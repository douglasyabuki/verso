"use client";

import { Pencil } from "lucide-react";
import { useRef } from "react";

import {
  type CareerActions,
  sectionQuickActions,
} from "@/components/career/quick-actions";
import { CareerSectionIcon } from "@/components/content/career-section-icon";
import { ContentStatusBadge } from "@/components/shared/semantic-badges/content-status-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { QuickActionsMenu } from "@/components/ui/quick-actions";
import { useListEntrance } from "@/hooks/use-list-entrance";
import type { CareerDocument } from "@/types-and-constants/career";

/** Render the original career overview card layout using schema-2 career records.
 * @param props Committed career content and guarded destination navigation.
 * @returns Profile, summary, and section cards without retired translation-review controls.
 * @example <CareerOverview document={head.document} navigate={navigate} />
 */
export function CareerOverview({
  document,
  navigate,
  actions,
}: {
  document: CareerDocument;
  navigate: (destination: string) => void;
  actions: CareerActions;
}) {
  const list = useRef<HTMLDivElement>(null);
  useListEntrance({
    getElements: () => [
      ...(list.current?.querySelectorAll<HTMLElement>(
        ":scope > [data-list-id]",
      ) ?? []),
    ],
    contextKey: "career-overview",
  });
  const sections = [
    {
      id: "profile",
      kind: "profile" as const,
      icon: undefined,
      label: "Profile",
      description: "Shared contact details for all resumes",
      destination: "profile",
      archived: false,
    },
    {
      id: "summary",
      kind: "summary" as const,
      icon: undefined,
      label: "Summary",
      description: "Reusable summary wording for each content language",
      destination: "summary",
      archived: false,
    },
    ...document.sections.map((section) => ({
      id: section.id,
      kind: section.kind,
      icon: section.icon,
      label: section.name || section.kind,
      description: `${section.entries.filter((entry) => !entry.archived).length} active · ${section.entries.filter((entry) => entry.archived).length} archived entries`,
      destination: `list/${section.id}`,
      archived: section.archived,
      record: section,
    })),
  ];
  return (
    <div className="flex flex-col gap-5">
      <p className="text-xs text-muted-foreground">Shared career content</p>
      <div ref={list} className="grid gap-4 @2xl:grid-cols-2">
        {sections.map((section) => (
          <Card
            key={section.id}
            data-list-id={section.id}
            data-quick-actions-row
            size="sm"
          >
            <CardHeader>
              <CardTitle
                size="section"
                className="flex items-center gap-2 [&>svg]:size-5 [&>svg]:shrink-0"
              >
                <CareerSectionIcon kind={section.kind} icon={section.icon} />
                {section.label}
                {section.archived && <ContentStatusBadge state="archived" />}
              </CardTitle>
              <CardDescription>{section.description}</CardDescription>
              {"record" in section && (
                <CardAction>
                  <QuickActionsMenu
                    actions={sectionQuickActions(
                      section.record,
                      actions,
                      navigate,
                      { includeCreateEntry: true },
                    )}
                    trigger={
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Actions for ${section.label}`}
                      />
                    }
                  />
                </CardAction>
              )}
            </CardHeader>
            <CardFooter className="mt-auto justify-end">
              <Button
                variant="outline"
                data-career-row={section.id}
                onClick={() => navigate(section.destination)}
              >
                <Pencil data-icon="inline-start" />
                {section.archived ? "Open section" : "Edit content"}
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
    </div>
  );
}

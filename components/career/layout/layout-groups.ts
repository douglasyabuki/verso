import {
  ContactRound,
  File,
  Heading1,
  List,
  type LucideIcon,
  Rows3,
  TableProperties,
  Type,
} from "lucide-react";

import {
  ARRANGEMENT_GROUP,
  dependentLayoutFields,
  ENTRIES_GROUP,
  layoutSettingGroups,
} from "@/types-and-constants/layout";

export type LayoutGroup = (typeof layoutSettingGroups)[number] & {
  icon: LucideIcon;
};

const groupIcons: Readonly<Record<string, LucideIcon>> = {
  "Page & margins": File,
  Text: Type,
  "Header & contacts": ContactRound,
  "Section headings": Heading1,
  [ENTRIES_GROUP]: Rows3,
  "Bullet lists": List,
  [ARRANGEMENT_GROUP]: TableProperties,
};

/** Layout groups with the icon each one shows in the editor. */
export const layoutGroups: readonly LayoutGroup[] = layoutSettingGroups.map(
  (group) => ({ ...group, icon: groupIcons[group.name] }),
);

/** Every setting a group owns, including nested ones, for resets, counts, and issue routing. */
export function groupKeys(group: LayoutGroup): string[] {
  return group.sections.flatMap(({ rows }) =>
    rows.flat().flatMap((key) => [key, ...(dependentLayoutFields[key] ?? [])]),
  );
}

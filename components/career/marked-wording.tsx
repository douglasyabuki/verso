import type { compareWording } from "@/lib/career/resume-comparison";

type Parts = NonNullable<ReturnType<typeof compareWording>>[number];

const markClassName =
  "bg-background text-foreground underline decoration-muted-foreground underline-offset-2";

/** Show one side of a wording comparison with its changed words marked.
 * @param props Parts from `compareWording`, or the whole value when it could not be segmented.
 * @returns The original text with `mark` elements around each change.
 * @example <MarkedWording value="Led a team" parts={segments?.[0]} />
 */
export function MarkedWording({
  value,
  parts,
}: {
  value: string;
  parts?: Parts;
}) {
  if (!parts) return <mark className={markClassName}>{value}</mark>;
  return parts.map(({ text, changed }, index) =>
    changed ? (
      <mark key={index} className={markClassName}>
        {text}
      </mark>
    ) : (
      text
    ),
  );
}

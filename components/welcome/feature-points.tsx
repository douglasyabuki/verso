/** Short list of named capabilities with one sentence each.
 * @param props Points in reading order.
 * @returns A ruled description list.
 * @example <FeaturePoints points={[{ title: "Reuse a look.", text: "Save a preset." }]} />
 */
export function FeaturePoints({
  points,
}: {
  points: { title: string; text: string }[];
}) {
  return (
    <dl className="mt-5 max-w-[50ch] border-t">
      {points.map(({ title, text }) => (
        <div key={title} className="border-b py-3">
          <dt className="font-medium">{title}</dt>
          <dd className="mt-0.5 leading-[1.55] text-pretty text-muted-foreground">
            {text}
          </dd>
        </div>
      ))}
    </dl>
  );
}

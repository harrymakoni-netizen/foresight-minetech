type PersonnelContext = {
  checkInId: string;
  name: string;
  declaredZoneId: string | null;
  assignedZoneId: string | null;
  lastZoneId: string | null;
  observedAt: string | null;
};

export function PersonnelContextSummary({ context, affectedZones = [] }: { context: unknown; affectedZones?: string[] }) {
  if (!Array.isArray(context) || !context.length) return null;
  return (
    <details className="fs-panel">
      <summary>Personnel at snapshot ({context.length})</summary>
      <p>Manual and last-known zones provide planning context. The simulation uses its stated inputs.</p>
      <ul>{(context as PersonnelContext[]).map((person) => {
        const zone = person.assignedZoneId ?? person.declaredZoneId ?? person.lastZoneId;
        return <li key={person.checkInId}>{person.name} · {zone ?? "Zone unknown"}
          {zone && affectedZones.includes(zone) && <> · potentially affected zone</>}
          {person.observedAt && <> · last hardware observation {new Date(person.observedAt).toLocaleString("en-GB")}</>}
        </li>;
      })}</ul>
    </details>
  );
}

import { fmtDateTime } from "../utils/helpers.js";

export default function Timeline({ events }) {
  const ordered = [...events].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <ol className="timeline">
      {ordered.map((e, i) => (
        <li key={`${e.at}-${i}`}>
          <span className="timeline-dot" />
          <div>
            <strong>{e.label}</strong>
            <span className="muted">{e.by} · {fmtDateTime(e.at)}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

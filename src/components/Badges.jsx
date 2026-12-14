import { slug } from "../utils/helpers.js";

export function StatusBadge({ status }) {
  return <span className={`badge badge-${slug(status)}`}>{status}</span>;
}

export function PriorityBadge({ priority }) {
  return (
    <span className={`badge badge-priority badge-${slug(priority)}`}>
      <span className="dot" /> {priority}
    </span>
  );
}

export function CategoryBadge({ category }) {
  return <span className="badge badge-category">{category}</span>;
}

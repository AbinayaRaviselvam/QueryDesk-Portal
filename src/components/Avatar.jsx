import { initials } from "../utils/helpers.js";

export default function Avatar({ name, size = "md" }) {
  return <span className={`avatar avatar-${size}`}>{initials(name)}</span>;
}

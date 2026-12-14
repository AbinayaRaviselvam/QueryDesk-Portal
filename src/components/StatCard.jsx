import Icon from "./Icon.jsx";

export default function StatCard({ label, value, icon, tone = "blue", hint }) {
  return (
    <div className={`card stat-card tone-${tone}`}>
      <div className="stat-icon"><Icon name={icon} size={20} /></div>
      <div>
        <span className="stat-label">{label}</span>
        <span className="stat-value">{value}</span>
        {hint && <span className="stat-hint">{hint}</span>}
      </div>
    </div>
  );
}

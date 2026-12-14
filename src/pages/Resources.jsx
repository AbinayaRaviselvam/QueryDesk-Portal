import { useEffect, useState } from "react";
import { api } from "../api/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { fmtDateTime } from "../utils/helpers.js";

export default function Resources() {
  const { user } = useAuth();
  const [resources, setResources] = useState(null);
  const [selected, setSelected] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.getResources().then(setResources).catch((e) => setError(e.message));
  }, []);

  const loadBookings = (id) => api.getBookings(id).then(setBookings).catch((e) => setError(e.message));

  const select = (r) => {
    setSelected(r);
    setError("");
    setSuccess("");
    loadBookings(r.id);
  };

  const book = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);
    try {
      await api.createBooking(user, {
        resource_id: selected.id,
        start_time: new Date(`${date}T${start}`).toISOString(),
        end_time: new Date(`${date}T${end}`).toISOString(),
      });
      setSuccess(`${selected.name} has been booked.`);
      loadBookings(selected.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!resources && !error) return <div className="spinner">Loading resources...</div>;

  return (
    <>
      <PageHeader eyebrow="Facilities" title="Campus resources" subtitle="Select a resource and reserve a time slot." />

      <div className="resource-grid">
        {(resources || []).map((r) => (
          <button type="button" key={r.id} className={`card resource-card ${selected?.id === r.id ? "selected" : ""}`} onClick={() => select(r)}>
            <span className="type">{r.type}</span>
            <h3>{r.name}</h3>
            <span className="muted">{r.location}</span>
          </button>
        ))}
      </div>

      {selected && (
        <div className="two-col">
          <div className="card">
            <h2>Book {selected.name}</h2>
            {error && <div className="alert alert-error">{error}</div>}
            {success && <div className="alert alert-success">{success}</div>}
            <form onSubmit={book}>
              <div className="field">
                <label htmlFor="date">Date</label>
                <input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="start">Start time</label>
                  <input id="start" type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
                </div>
                <div className="field">
                  <label htmlFor="end">End time</label>
                  <input id="end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
                </div>
              </div>
              <button className="btn" disabled={loading}>{loading ? "Booking..." : "Book slot"}</button>
            </form>
          </div>

          <div className="card">
            <h2>Existing bookings</h2>
            {bookings.length === 0 ? (
              <p className="empty">No bookings yet. All slots are free.</p>
            ) : (
              <ul className="booking-list">
                {bookings.map((b) => (
                  <li key={b.id}>{fmtDateTime(b.start_time)} to {fmtDateTime(b.end_time)}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {!selected && error && <div className="alert alert-error">{error}</div>}
    </>
  );
}

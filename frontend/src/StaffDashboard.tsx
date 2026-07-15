import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertRecord, AlertStatus, createSpecialist, getAlerts, getSpecialists, getStaffWebSocketUrl, SpecialistAvailability, SpecialistRecord, StaffSocketEvent, updateAlert, updateSpecialist } from "./api";
import StaffMap from "./StaffMap";

const statusLabels: Record<AlertStatus, string> = {
  new: "New",
  assigned: "Assigned",
  en_route: "En route",
  on_scene: "On scene",
  closed: "Closed",
};

const categoryLabels: Record<string, string> = {
  traffic_stop: "Traffic stop",
  person_detained: "Someone detained",
  arrest: "Arrest",
  search: "Search",
  multiple_units: "Several police vehicles",
  helicopter: "Police helicopter",
  other: "Other",
  not_sure: "Not sure",
};

type ConnectionState = "disconnected" | "connecting" | "live";
type Filter = "active" | "all" | AlertStatus;

function ageLabel(createdAt: string) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(createdAt).toLocaleDateString();
}

function shortAddress(address: string) {
  return address.split(",").slice(0, 2).join(",").trim() || address;
}

export default function StaffDashboard() {
  const [key, setKey] = useState(sessionStorage.getItem("cwsd_staff_key") || "");
  const [authenticated, setAuthenticated] = useState(false);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("active");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>("disconnected");
  const [newAlertNotice, setNewAlertNotice] = useState("");
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [showSpecialists, setShowSpecialists] = useState(false);
  const [newSpecialistName, setNewSpecialistName] = useState("");
  const [newSpecialistEmail, setNewSpecialistEmail] = useState("");
  const [savingAssignment, setSavingAssignment] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<number | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const shouldReconnectRef = useRef(true);

  const mergeAlert = useCallback((incoming: AlertRecord, placeFirst = false) => {
    setAlerts((items) => {
      const exists = items.some((item) => item.id === incoming.id);
      if (!exists) return [incoming, ...items];
      const updated = items.map((item) => (item.id === incoming.id ? incoming : item));
      return placeFirst ? [incoming, ...updated.filter((item) => item.id !== incoming.id)] : updated;
    });
  }, []);

  async function load() {
    if (!key) return;
    setLoading(true);
    setError("");
    try {
      const [data, staff] = await Promise.all([getAlerts(key), getSpecialists(key)]);
      setAlerts(data);
      setSpecialists(staff);
      setSelectedId((current) => current ?? data.find((item) => item.status !== "closed")?.id ?? data[0]?.id ?? null);
      sessionStorage.setItem("cwsd_staff_key", key);
      setAuthenticated(true);
    } catch (err) {
      setAuthenticated(false);
      setError(err instanceof Error ? err.message : "Unable to load alerts");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (key) load();
  }, []);

  useEffect(() => {
    if (!authenticated || !key) return;
    shouldReconnectRef.current = true;

    const clearTimers = () => {
      if (reconnectRef.current) window.clearTimeout(reconnectRef.current);
      if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
      reconnectRef.current = null;
      heartbeatRef.current = null;
    };

    const connect = () => {
      clearTimers();
      setConnection("connecting");
      const socket = new WebSocket(getStaffWebSocketUrl(key));
      socketRef.current = socket;

      socket.onopen = () => {
        setConnection("live");
        heartbeatRef.current = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send("ping");
        }, 25000);
      };

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as StaffSocketEvent;
          if (message.type === "alert.created") {
            mergeAlert(message.alert, true);
            setSelectedId(message.alert.id);
            setFilter("active");
            setNewAlertNotice(`New police-presence alert at ${shortAddress(message.alert.approximate_address)}`);
            window.setTimeout(() => setNewAlertNotice(""), 7000);
          } else if (message.type === "alert.updated") {
            mergeAlert(message.alert);
          } else if (message.type === "specialist.created") {
            setSpecialists((items) => [...items.filter((item) => item.id !== message.specialist.id), message.specialist].sort((a, b) => a.name.localeCompare(b.name)));
          } else if (message.type === "specialist.updated") {
            setSpecialists((items) => items.map((item) => item.id === message.specialist.id ? message.specialist : item).filter((item) => item.active));
          }
        } catch {
          setError("A live dashboard message could not be read.");
        }
      };

      socket.onerror = () => socket.close();
      socket.onclose = () => {
        clearTimers();
        setConnection("disconnected");
        if (shouldReconnectRef.current) reconnectRef.current = window.setTimeout(connect, 2500);
      };
    };

    connect();
    return () => {
      shouldReconnectRef.current = false;
      clearTimers();
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [authenticated, key, mergeAlert]);

  async function changeStatus(alert: AlertRecord, status: AlertStatus) {
    try {
      const updated = await updateAlert(key, alert.id, { status });
      mergeAlert(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    }
  }

  async function assignSpecialist(alert: AlertRecord, specialistName: string) {
    setSavingAssignment(true);
    setError("");
    try {
      const updated = await updateAlert(key, alert.id, {
        assigned_to: specialistName || null,
        status: specialistName ? "assigned" : "new",
      });
      mergeAlert(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Assignment failed");
    } finally {
      setSavingAssignment(false);
    }
  }

  async function addSpecialist() {
    if (!newSpecialistName.trim()) return;
    try {
      const created = await createSpecialist(key, {
        name: newSpecialistName.trim(),
        email: newSpecialistEmail.trim() || null,
        availability: "available",
      });
      setSpecialists((items) => [...items, created].sort((a, b) => a.name.localeCompare(b.name)));
      setNewSpecialistName("");
      setNewSpecialistEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add specialist");
    }
  }

  async function setAvailability(specialist: SpecialistRecord, availability: SpecialistAvailability) {
    try {
      const updated = await updateSpecialist(key, specialist.id, { availability });
      setSpecialists((items) => items.map((item) => item.id === updated.id ? updated : item));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update specialist");
    }
  }

  function signOut() {
    sessionStorage.removeItem("cwsd_staff_key");
    setAuthenticated(false);
    setAlerts([]);
    setSelectedId(null);
    setKey("");
  }

  const filteredAlerts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return alerts.filter((alert) => {
      const statusMatch = filter === "all" || (filter === "active" ? alert.status !== "closed" : alert.status === filter);
      const searchMatch = !needle || [alert.approximate_address, alert.category, alert.note, alert.unit_count]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle);
      return statusMatch && searchMatch;
    });
  }, [alerts, filter, query]);

  const selectedAlert = alerts.find((item) => item.id === selectedId) ?? null;
  const activeCount = alerts.filter((a) => a.status !== "closed").length;
  const newCount = alerts.filter((a) => a.status === "new").length;
  const respondingCount = alerts.filter((a) => a.status === "en_route" || a.status === "on_scene").length;
  const todayCount = alerts.filter((a) => new Date(a.created_at).toDateString() === new Date().toDateString()).length;

  if (!authenticated) {
    return (
      <main className="staff-shell staff-login-shell">
        <header className="staff-header">
          <div><p className="eyebrow">Private operations</p><h1>Community Watch SD</h1></div>
          <a href="/">Public report</a>
        </header>
        <section className="staff-login card">
          <h2>Staff access</h2>
          <label>Access key<input type="password" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") load(); }} /></label>
          <button className="primary" onClick={load}>{loading ? "Opening…" : "Open dispatch center"}</button>
        </section>
        {error && <div className="error">{error}</div>}
      </main>
    );
  }

  return (
    <main className="dispatch-app">
      <aside className="dispatch-sidebar">
        <div className="dispatch-brand"><span className="brand-mark">CW</span><div><strong>Community Watch SD</strong><small>Dispatch Center</small></div></div>
        <nav aria-label="Dispatch navigation">
          <button className="nav-item active"><span>●</span> Live dispatch</button>
          <button className="nav-item" onClick={() => setFilter("new")}><span>○</span> New alerts <b>{newCount}</b></button>
          <button className="nav-item" onClick={() => setFilter("en_route")}><span>○</span> En route</button>
          <button className="nav-item" onClick={() => setFilter("on_scene")}><span>○</span> On scene</button>
          <button className="nav-item" onClick={() => setFilter("closed")}><span>○</span> Closed</button>
          <button className="nav-item" onClick={() => setShowSpecialists(true)}><span>○</span> Specialists <b>{specialists.filter((item) => item.availability === "available").length}</b></button>
        </nav>
        <div className="sidebar-footer">
          <a href="/">Public report</a>
          <button onClick={signOut}>Sign out</button>
        </div>
      </aside>

      <section className="dispatch-workspace">
        <header className="operations-header">
          <div><p className="eyebrow">Private operations</p><h1>Live Dispatch</h1><p>Monitor and respond to police-presence reports across San Diego.</p></div>
          <div className="operations-header-actions">
            <span className={`live-indicator ${connection}`}><i />{connection === "live" ? "Live connection" : connection === "connecting" ? "Connecting" : "Reconnecting"}</span>
            <button className="secondary compact-action" onClick={load}>Refresh</button>
          </div>
        </header>

        {newAlertNotice && <div className="live-alert-banner" role="alert">🚨 {newAlertNotice}</div>}

        <section className="operations-metrics" aria-label="Dispatch summary">
          <article><span>Active incidents</span><strong>{activeCount}</strong><small>Currently open</small></article>
          <article className="metric-new"><span>New alerts</span><strong>{newCount}</strong><small>Awaiting review</small></article>
          <article><span>Responding</span><strong>{respondingCount}</strong><small>En route or on scene</small></article>
          <article><span>Reported today</span><strong>{todayCount}</strong><small>Since midnight</small></article>
        </section>

        <section className="operations-grid">
          <aside className="incident-queue-panel">
            <div className="queue-panel-header"><div><p className="eyebrow">Incident queue</p><h2>Active alerts</h2></div><span>{filteredAlerts.length}</span></div>
            <input className="queue-search" aria-label="Search alerts" placeholder="Search address or notes" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="filter-row">
              {(["active", "new", "en_route", "on_scene", "closed", "all"] as Filter[]).map((value) => (
                <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>
                  {value === "active" ? "Active" : value === "all" ? "All" : statusLabels[value as AlertStatus]}
                </button>
              ))}
            </div>
            <div className="queue-list operations-queue">
              {!filteredAlerts.length && <div className="queue-empty">No alerts match this view.</div>}
              {filteredAlerts.map((alert) => (
                <button key={alert.id} className={`queue-item ${selectedId === alert.id ? "selected" : ""} ${alert.status === "new" ? "unread" : ""}`} onClick={() => setSelectedId(alert.id)}>
                  <div className="queue-item-top"><span className={`status ${alert.status}`}>{statusLabels[alert.status]}</span><time>{ageLabel(alert.created_at)}</time></div>
                  <strong>{shortAddress(alert.approximate_address)}</strong>
                  <span>{alert.category ? categoryLabels[alert.category] || alert.category : "Pin only"}{alert.unit_count ? ` • ${alert.unit_count} units` : ""}</span>
                  {alert.assigned_to && <small className="queue-assigned">Assigned to {alert.assigned_to}</small>}
                </button>
              ))}
            </div>
          </aside>

          <section className="operations-map-panel">
            <div className="panel-heading"><div><p className="eyebrow">Operations map</p><h2>San Diego live incidents</h2></div><span className="map-count">{activeCount} active</span></div>
            <StaffMap alerts={alerts.filter((alert) => alert.status !== "closed")} selectedId={selectedId} onSelect={setSelectedId} />
            <div className="map-legend"><span><i className="legend-new" />New</span><span><i className="legend-progress" />Assigned / en route</span><span><i className="legend-scene" />On scene</span></div>
          </section>

          <aside className="incident-command-panel">
            {!selectedAlert && <div className="command-empty"><strong>Select an alert</strong><p>Choose an incident from the queue or map.</p></div>}
            {selectedAlert && <>
              <div className="command-header"><div><p className="eyebrow">Incident #{selectedAlert.id}</p><h2>{shortAddress(selectedAlert.approximate_address)}</h2><p>{ageLabel(selectedAlert.created_at)} • {new Date(selectedAlert.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p></div><span className={`status large ${selectedAlert.status}`}>{statusLabels[selectedAlert.status]}</span></div>
              <div className="command-address">{selectedAlert.approximate_address}</div>
              <div className="command-facts">
                <div><span>Activity</span><strong>{selectedAlert.category ? categoryLabels[selectedAlert.category] || selectedAlert.category : "Pin only"}</strong></div>
                <div><span>Police units</span><strong>{selectedAlert.unit_count || "Not provided"}</strong></div>
                <div><span>GPS accuracy</span><strong>{selectedAlert.accuracy_meters ? `±${Math.round(selectedAlert.accuracy_meters)} m` : "Unknown"}</strong></div>
              </div>
              {selectedAlert.note && <div className="detail-note"><span>Community note</span><p>{selectedAlert.note}</p></div>}
              <label className="command-status">Assign specialist
                <select value={selectedAlert.assigned_to || ""} disabled={savingAssignment} onChange={(e) => assignSpecialist(selectedAlert, e.target.value)}>
                  <option value="">Unassigned</option>
                  {specialists.filter((item) => item.active).map((specialist) => (
                    <option key={specialist.id} value={specialist.name}>{specialist.name} — {specialist.availability.replace("_", " ")}</option>
                  ))}
                </select>
              </label>
              {selectedAlert.assigned_to && <div className="assignment-banner"><span>Assigned responder</span><strong>{selectedAlert.assigned_to}</strong></div>}
              <label className="command-status">Incident status<select value={selectedAlert.status} onChange={(e) => changeStatus(selectedAlert, e.target.value as AlertStatus)}>{Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
              <a className="primary link-button command-directions" href={`https://www.google.com/maps/dir/?api=1&destination=${selectedAlert.latitude},${selectedAlert.longitude}`} target="_blank" rel="noreferrer">Open directions</a>
              <div className="command-timeline">
                <p className="eyebrow">Incident timeline</p>
                <div><i className="timeline-dot" /><span><strong>Alert received</strong><small>{new Date(selectedAlert.created_at).toLocaleString()}</small></span></div>
                <div><i className="timeline-dot muted-dot" /><span><strong>Current status: {statusLabels[selectedAlert.status]}</strong><small>Last updated {ageLabel(selectedAlert.updated_at)}</small></span></div>
              </div>
            </>}
          </aside>
        </section>

        {error && <div className="error">{error}</div>}
      </section>

      {showSpecialists && <div className="modal-backdrop" role="presentation" onMouseDown={() => setShowSpecialists(false)}>
        <section className="specialist-modal" role="dialog" aria-modal="true" aria-labelledby="specialist-title" onMouseDown={(e) => e.stopPropagation()}>
          <div className="specialist-modal-header"><div><p className="eyebrow">Team management</p><h2 id="specialist-title">Police Accountability Specialists</h2></div><button className="modal-close" onClick={() => setShowSpecialists(false)}>×</button></div>
          <div className="add-specialist-form">
            <input placeholder="Full name" value={newSpecialistName} onChange={(e) => setNewSpecialistName(e.target.value)} />
            <input type="email" placeholder="Email (optional)" value={newSpecialistEmail} onChange={(e) => setNewSpecialistEmail(e.target.value)} />
            <button className="primary" onClick={addSpecialist}>Add specialist</button>
          </div>
          <div className="specialist-list">
            {!specialists.length && <p className="queue-empty">No specialists have been added yet.</p>}
            {specialists.map((specialist) => <article key={specialist.id} className="specialist-row">
              <div className="specialist-avatar">{specialist.name.split(" ").map((part) => part[0]).slice(0,2).join("")}</div>
              <div className="specialist-info"><strong>{specialist.name}</strong><span>{specialist.email || specialist.role}</span></div>
              <select value={specialist.availability} onChange={(e) => setAvailability(specialist, e.target.value as SpecialistAvailability)}>
                <option value="available">Available</option><option value="busy">Busy</option><option value="off_duty">Off duty</option>
              </select>
            </article>)}
          </div>
        </section>
      </div>}
    </main>
  );
}

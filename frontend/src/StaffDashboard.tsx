import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertRecord, AlertStatus, getAlerts, getStaffWebSocketUrl, StaffSocketEvent, updateAlert } from "./api";
import StaffMap from "./StaffMap";

const statusLabels: Record<AlertStatus, string> = { new: "New", assigned: "Assigned", en_route: "En route", on_scene: "On scene", closed: "Closed" };
const categoryLabels: Record<string, string> = { traffic_stop: "Traffic stop", person_detained: "Someone detained", arrest: "Arrest", search: "Search", multiple_units: "Several police vehicles", helicopter: "Police helicopter", other: "Other", not_sure: "Not sure" };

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
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<number | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const shouldReconnectRef = useRef(true);

  const mergeAlert = useCallback((incoming: AlertRecord, placeFirst = false) => {
    setAlerts((items) => {
      const exists = items.some((item) => item.id === incoming.id);
      if (!exists) return [incoming, ...items];
      const updated = items.map((item) => item.id === incoming.id ? incoming : item);
      if (!placeFirst) return updated;
      return [incoming, ...updated.filter((item) => item.id !== incoming.id)];
    });
  }, []);

  async function load() {
    if (!key) return;
    setLoading(true);
    setError("");
    try {
      const data = await getAlerts(key);
      setAlerts(data);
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

  useEffect(() => { if (key) load(); }, []);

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
            setNewAlertNotice(`New alert: ${message.alert.approximate_address}`);
            window.setTimeout(() => setNewAlertNotice(""), 7000);
          } else if (message.type === "alert.updated") {
            mergeAlert(message.alert);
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
        .filter(Boolean).join(" ").toLowerCase().includes(needle);
      return statusMatch && searchMatch;
    });
  }, [alerts, filter, query]);

  const selectedAlert = alerts.find((item) => item.id === selectedId) ?? null;
  const activeCount = alerts.filter((a) => a.status !== "closed").length;
  const newCount = alerts.filter((a) => a.status === "new").length;
  const respondingCount = alerts.filter((a) => a.status === "en_route" || a.status === "on_scene").length;
  const todayCount = alerts.filter((a) => new Date(a.created_at).toDateString() === new Date().toDateString()).length;

  return <main className="staff-shell v11">
    <header className="staff-header">
      <div><p className="eyebrow">Private operations</p><h1>Community Watch SD</h1><p className="staff-subtitle">Live police-presence dispatch</p></div>
      <div className="staff-header-actions">
        {authenticated && <span className={`live-indicator ${connection}`}><i />{connection === "live" ? "Live" : connection === "connecting" ? "Connecting" : "Reconnecting"}</span>}
        {authenticated && <button className="text-button compact" onClick={signOut}>Sign out</button>}
        <a href="/">Public report</a>
      </div>
    </header>

    {!authenticated && <section className="staff-login card"><h2>Staff access</h2><label>Access key<input type="password" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") load(); }} /></label><button className="primary" onClick={load}>{loading ? "Opening…" : "Open dashboard"}</button></section>}

    {authenticated && <>
      {newAlertNotice && <div className="live-alert-banner" role="alert">🚨 {newAlertNotice}</div>}

      <section className="dispatch-stats" aria-label="Dispatch summary">
        <div><span>Active incidents</span><strong>{activeCount}</strong></div>
        <div><span>New alerts</span><strong>{newCount}</strong></div>
        <div><span>Responding</span><strong>{respondingCount}</strong></div>
        <div><span>Reported today</span><strong>{todayCount}</strong></div>
      </section>

      <section className="dispatch-grid">
        <div className="map-panel card">
          <div className="panel-heading"><div><p className="eyebrow">Operations map</p><h2>Live incidents</h2></div><span className="map-count">{activeCount} active</span></div>
          <StaffMap alerts={alerts} selectedId={selectedId} onSelect={setSelectedId} />
          <div className="map-legend"><span><i className="legend-new" />New</span><span><i className="legend-progress" />Assigned / en route</span><span><i className="legend-scene" />On scene</span></div>
        </div>

        <aside className="queue-panel">
          <div className="queue-tools">
            <div><p className="eyebrow">Incident queue</p><h2>Alerts</h2></div>
            <button className="secondary compact-action" onClick={load}>Refresh</button>
          </div>
          <input className="queue-search" aria-label="Search alerts" placeholder="Search address or notes" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="filter-row">
            {(["active", "new", "en_route", "on_scene", "closed", "all"] as Filter[]).map((value) => <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>{value === "active" ? "Active" : value === "all" ? "All" : statusLabels[value as AlertStatus]}</button>)}
          </div>
          <div className="queue-list">
            {!filteredAlerts.length && <div className="queue-empty">No alerts match this view.</div>}
            {filteredAlerts.map((alert) => <button key={alert.id} className={`queue-item ${selectedId === alert.id ? "selected" : ""} ${alert.status === "new" ? "unread" : ""}`} onClick={() => setSelectedId(alert.id)}>
              <div className="queue-item-top"><span className={`status ${alert.status}`}>{statusLabels[alert.status]}</span><time>{ageLabel(alert.created_at)}</time></div>
              <strong>{alert.approximate_address}</strong>
              <span>{alert.category ? categoryLabels[alert.category] || alert.category : "Pin only"}{alert.unit_count ? ` • ${alert.unit_count} units` : ""}</span>
            </button>)}
          </div>
        </aside>
      </section>

      {selectedAlert && <section className="incident-detail card">
        <div className="detail-header">
          <div><p className="eyebrow">Selected incident</p><h2>{selectedAlert.approximate_address}</h2><p>{new Date(selectedAlert.created_at).toLocaleString()} • {selectedAlert.latitude.toFixed(6)}, {selectedAlert.longitude.toFixed(6)}</p></div>
          <span className={`status large ${selectedAlert.status}`}>{statusLabels[selectedAlert.status]}</span>
        </div>
        <div className="detail-facts">
          <div><span>Activity</span><strong>{selectedAlert.category ? categoryLabels[selectedAlert.category] || selectedAlert.category : "Not provided"}</strong></div>
          <div><span>Police units</span><strong>{selectedAlert.unit_count || "Not provided"}</strong></div>
          <div><span>GPS accuracy</span><strong>{selectedAlert.accuracy_meters ? `±${Math.round(selectedAlert.accuracy_meters)} meters` : "Unknown"}</strong></div>
        </div>
        {selectedAlert.note && <div className="detail-note"><span>Community note</span><p>{selectedAlert.note}</p></div>}
        <div className="detail-actions">
          <a className="secondary link-button" href={`https://www.google.com/maps/dir/?api=1&destination=${selectedAlert.latitude},${selectedAlert.longitude}`} target="_blank" rel="noreferrer">Open directions</a>
          <label>Status<select value={selectedAlert.status} onChange={(e) => changeStatus(selectedAlert, e.target.value as AlertStatus)}>{Object.entries(statusLabels).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>
        </div>
      </section>}
    </>}
    {error && <div className="error">{error}</div>}
  </main>;
}

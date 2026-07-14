import { useEffect, useRef, useState } from "react";
import { AlertRecord, AlertStatus, getAlerts, getStaffWebSocketUrl, StaffSocketEvent, updateAlert } from "./api";

const statusLabels: Record<AlertStatus, string> = { new: "New", assigned: "Assigned", en_route: "En route", on_scene: "On scene", closed: "Closed" };
const categoryLabels: Record<string, string> = { traffic_stop: "Traffic stop", person_detained: "Someone detained", arrest: "Arrest", search: "Search", multiple_units: "Several police vehicles", helicopter: "Police helicopter", other: "Other", not_sure: "Not sure" };

type ConnectionState = "disconnected" | "connecting" | "live";

export default function StaffDashboard() {
  const [key, setKey] = useState(sessionStorage.getItem("cwsd_staff_key") || "");
  const [authenticated, setAuthenticated] = useState(false);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>("disconnected");
  const [newAlertNotice, setNewAlertNotice] = useState("");
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<number | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const shouldReconnectRef = useRef(true);

  function mergeAlert(incoming: AlertRecord, placeFirst = false) {
    setAlerts((items) => {
      const exists = items.some((item) => item.id === incoming.id);
      if (!exists) return [incoming, ...items];
      const updated = items.map((item) => item.id === incoming.id ? incoming : item);
      if (!placeFirst) return updated;
      return [incoming, ...updated.filter((item) => item.id !== incoming.id)];
    });
  }

  async function load() {
    if (!key) return;
    setLoading(true);
    setError("");
    try {
      const data = await getAlerts(key);
      setAlerts(data);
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
  }, [authenticated, key]);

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
    setKey("");
  }

  return <main className="staff-shell">
    <header className="staff-header">
      <div><p className="eyebrow">Private operations</p><h1>Community Watch SD</h1></div>
      <div className="staff-header-actions">
        {authenticated && <span className={`live-indicator ${connection}`}><i />{connection === "live" ? "Live" : connection === "connecting" ? "Connecting" : "Reconnecting"}</span>}
        {authenticated && <button className="text-button compact" onClick={signOut}>Sign out</button>}
        <a href="/">Public report</a>
      </div>
    </header>

    {!authenticated && <section className="staff-login card"><h2>Staff access</h2><label>Access key<input type="password" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") load(); }} /></label><button className="primary" onClick={load}>{loading ? "Opening…" : "Open dashboard"}</button></section>}

    {authenticated && <>
      {newAlertNotice && <div className="live-alert-banner" role="alert">🚨 {newAlertNotice}</div>}
      <div className="stats"><div><strong>{alerts.filter(a=>a.status!=="closed").length}</strong><span>Active</span></div><div><strong>{alerts.filter(a=>a.status==="new").length}</strong><span>New</span></div><div><strong>{alerts.filter(a=>a.status==="on_scene").length}</strong><span>On scene</span></div></div>
      <div className="toolbar"><span className="muted">New reports appear automatically.</span><button className="secondary" onClick={load}>Refresh</button></div>
      {!alerts.length && !loading && <section className="card empty-state"><h2>No alerts yet</h2><p>The dashboard is live and waiting for the next police-presence report.</p></section>}
      <section className="alert-list">{alerts.map((alert) => <article className={`alert-card ${alert.status === "new" ? "new-alert" : ""}`} key={alert.id}>
        <div className="alert-top"><span className={`status ${alert.status}`}>{statusLabels[alert.status]}</span><time>{new Date(alert.created_at).toLocaleString()}</time></div>
        <h2>{alert.approximate_address}</h2>
        <p className="coordinates">{alert.latitude.toFixed(6)}, {alert.longitude.toFixed(6)}{alert.accuracy_meters ? ` • ±${Math.round(alert.accuracy_meters)}m` : ""}</p>
        <div className="alert-facts"><span>{alert.category ? categoryLabels[alert.category] || alert.category : "No category"}</span><span>{alert.unit_count ? `${alert.unit_count} units` : "Unit count skipped"}</span></div>
        {alert.note && <p className="report-note">“{alert.note}”</p>}
        <div className="alert-actions"><a className="secondary link-button" href={`https://www.google.com/maps/dir/?api=1&destination=${alert.latitude},${alert.longitude}`} target="_blank" rel="noreferrer">Directions</a>
          <select value={alert.status} onChange={(e) => changeStatus(alert, e.target.value as AlertStatus)}>{Object.entries(statusLabels).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select>
        </div>
      </article>)}</section>
    </>}
    {error && <div className="error">{error}</div>}
  </main>;
}

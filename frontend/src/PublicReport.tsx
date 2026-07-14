import { useState } from "react";
import { checkLocation, createAlert } from "./api";
import PinMap from "./PinMap";

type Step = "intro" | "locating" | "map" | "details" | "success";

const categories = [
  ["traffic_stop", "Traffic stop"],
  ["person_detained", "Someone detained"],
  ["arrest", "Arrest"],
  ["search", "Search"],
  ["multiple_units", "Several police vehicles"],
  ["helicopter", "Police helicopter"],
  ["not_sure", "Not sure"],
  ["other", "Other"],
];

export default function PublicReport() {
  const [step, setStep] = useState<Step>("intro");
  const [location, setLocation] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [address, setAddress] = useState("");
  const [category, setCategory] = useState("");
  const [unitCount, setUnitCount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const complaintUrl = import.meta.env.VITE_COPSTOP_COMPLAINT_URL || "https://copstopsd.org/complaint";

  function requestLocation() {
    setError("");
    if (!navigator.geolocation) {
      setError("This device does not support location services.");
      return;
    }
    setStep("locating");
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const next = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        };
        setLocation(next);
        try {
          const result = await checkLocation(next.lat, next.lng);
          if (!result.inside_city) {
            setStep("intro");
            setError("This service currently accepts reports only inside the City of San Diego.");
            return;
          }
          setAddress(result.approximate_address || "Location confirmed");
          setStep("map");
        } catch (err) {
          setStep("intro");
          setError(err instanceof Error ? err.message : "We could not verify the location.");
        }
      },
      (geoError) => {
        setStep("intro");
        const message = geoError.code === geoError.PERMISSION_DENIED
          ? "Location permission is required to drop a police-presence pin. Enable location access and try again."
          : "We could not determine your location. Pull over safely, check location services, and try again.";
        setError(message);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function verifyMovedPin() {
    if (!location) return;
    setBusy(true);
    setError("");
    try {
      const result = await checkLocation(location.lat, location.lng);
      if (!result.inside_city) {
        setError("Move the pin inside the City of San Diego before continuing.");
        return;
      }
      setAddress(result.approximate_address || "Location confirmed");
      setStep("details");
    } catch (err) {
      setError(err instanceof Error ? err.message : "We could not verify the pin.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!location) return;
    setBusy(true);
    setError("");
    try {
      await createAlert({
        latitude: location.lat,
        longitude: location.lng,
        accuracy_meters: location.accuracy,
        category: category || null,
        unit_count: unitCount || null,
        note: note.trim() || null,
      });
      setStep("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The alert could not be submitted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="public-shell">
      <header className="brand-header">
        <div className="brand-mark">CW</div>
        <div><strong>Community Watch SD</strong><span>Community police-presence alerts</span></div>
      </header>

      {step === "intro" && (
        <section className="hero card">
          <p className="eyebrow">Anonymous • under 10 seconds</p>
          <h1>See police activity?</h1>
          <p>Pull over safely, then use your current location to alert a Police Accountability Specialist.</p>
          <button className="primary giant" onClick={requestLocation}>Drop a police-presence pin</button>
          <p className="safety">Do not use this feature while your vehicle is moving. This is not 911.</p>
        </section>
      )}

      {step === "locating" && <section className="card centered"><div className="spinner"/><h2>Getting your location…</h2><p>Location access is required.</p></section>}

      {step === "map" && location && (
        <section className="card map-card">
          <p className="eyebrow">Step 1 of 2</p><h2>Confirm the pin</h2>
          <p>Drag the pin or tap the map if the police activity is nearby rather than exactly where you are.</p>
          <PinMap latitude={location.lat} longitude={location.lng} onMove={(lat, lng) => setLocation({ ...location, lat, lng })}/>
          <div className="address-box">{address}</div>
          <button className="primary" disabled={busy} onClick={verifyMovedPin}>{busy ? "Checking…" : "Use this location"}</button>
        </section>
      )}

      {step === "details" && (
        <section className="card">
          <p className="eyebrow">Step 2 of 2 • everything below is optional</p><h2>What are you seeing?</h2>
          <div className="choice-grid">
            {categories.map(([value, label]) => <button key={value} className={category === value ? "choice selected" : "choice"} onClick={() => setCategory(category === value ? "" : value)}>{label}</button>)}
          </div>
          <label>Police vehicles or units
            <select value={unitCount} onChange={(e) => setUnitCount(e.target.value)}>
              <option value="">Skip</option><option>1</option><option>2–3</option><option>4 or more</option><option>Not sure</option>
            </select>
          </label>
          <label>Short note <span className="muted">({note.length}/280)</span>
            <textarea maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional: direction of travel, vehicle description, or what is happening"/>
          </label>
          <button className="primary giant" disabled={busy} onClick={submit}>{busy ? "Submitting…" : "Submit anonymous pin"}</button>
          <button className="text-button" onClick={submit} disabled={busy}>Skip details and submit</button>
        </section>
      )}

      {step === "success" && (
        <section className="card success centered">
          <div className="success-icon">✓</div><h1>Police presence reported</h1>
          <p>Your anonymous location alert was sent to the Community Watch SD team.</p>
          <a className="primary link-button" href={complaintUrl} target="_blank" rel="noreferrer">File a complaint on CopStopSD</a>
          <button className="secondary" onClick={() => window.location.reload()}>Done</button>
        </section>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <footer>Location is required. No name, phone number, email, or account is requested.</footer>
    </main>
  );
}

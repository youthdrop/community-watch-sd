import { useState } from "react";
import { checkLocation, createAlert } from "./api";
import PinMap from "./PinMap";

type Step = "intro" | "locating" | "report" | "success";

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
  const [showDetails, setShowDetails] = useState(false);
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
          setStep("report");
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

  async function submit() {
    if (!location) return;
    setBusy(true);
    setError("");

    try {
      const result = await checkLocation(location.lat, location.lng);
      if (!result.inside_city) {
        setError("Move the pin inside the City of San Diego before submitting.");
        return;
      }
      setAddress(result.approximate_address || address || "Location confirmed");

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
    <main className="public-shell fast-report">
      <header className="brand-header">
        <div className="brand-mark">CW</div>
        <div><strong>Community Watch SD</strong><span>Anonymous police-presence alerts</span></div>
      </header>

      {step === "intro" && (
        <section className="hero card fast-hero">
          <p className="eyebrow">Anonymous • location required</p>
          <h1>See police presence?</h1>
          <p>Pull over safely and alert a Police Accountability Specialist using your current location.</p>
          <button className="primary giant drop-pin-button" onClick={requestLocation}>Drop a pin now</button>
          <div className="privacy-strip"><strong>No account.</strong> No name, phone number, or email.</div>
          <p className="safety">Do not use this feature while your vehicle is moving. Community Watch SD is not 911.</p>
        </section>
      )}

      {step === "locating" && (
        <section className="card centered locating-card">
          <div className="spinner"/>
          <h2>Getting your location…</h2>
          <p>Allow location access when your device asks.</p>
        </section>
      )}

      {step === "report" && location && (
        <section className="card map-card quick-report-card">
          <div className="quick-report-heading">
            <div>
              <p className="eyebrow">Confirm and submit</p>
              <h2>Police presence location</h2>
            </div>
            <span className="anonymous-badge">Anonymous</span>
          </div>
          <p className="map-instruction">The pin starts at your location. Drag it or tap the map if the police activity is nearby.</p>
          <PinMap
            latitude={location.lat}
            longitude={location.lng}
            onMove={(lat, lng) => setLocation({ ...location, lat, lng })}
          />
          <div className="address-box"><span>Approximate location</span><strong>{address}</strong></div>

          <button className="details-toggle" type="button" onClick={() => setShowDetails((open) => !open)} aria-expanded={showDetails}>
            <span>{showDetails ? "Hide optional details" : "Add optional details"}</span>
            <span aria-hidden="true">{showDetails ? "−" : "+"}</span>
          </button>

          {showDetails && (
            <div className="optional-details">
              <p className="optional-note">Everything below is optional. Skip it when you need to report quickly.</p>
              <div className="choice-grid">
                {categories.map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className={category === value ? "choice selected" : "choice"}
                    onClick={() => setCategory(category === value ? "" : value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label>Police vehicles or units
                <select value={unitCount} onChange={(e) => setUnitCount(e.target.value)}>
                  <option value="">Skip</option>
                  <option>1</option>
                  <option>2–3</option>
                  <option>4 or more</option>
                  <option>Not sure</option>
                </select>
              </label>
              <label>Short note <span className="muted">({note.length}/280)</span>
                <textarea
                  maxLength={280}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional: direction of travel, vehicle description, or what is happening"
                />
              </label>
            </div>
          )}

          <button className="primary giant submit-pin-button" disabled={busy} onClick={submit}>
            {busy ? "Submitting…" : "Submit anonymous pin"}
          </button>
          <p className="single-action-note">Only the pin is required. Details can be left blank.</p>
        </section>
      )}

      {step === "success" && (
        <section className="card success centered">
          <div className="success-icon">✓</div>
          <h1>Report received</h1>
          <p>Your anonymous location was shared with the Community Watch SD team.</p>
          <a className="primary link-button" href={complaintUrl} target="_blank" rel="noreferrer">File a complaint on CopStopSD</a>
          <button className="secondary" onClick={() => window.location.reload()}>Done</button>
        </section>
      )}

      {error && <div className="error" role="alert">{error}</div>}
      <footer>Public reporting does not require sign-in. Staff access is separate at /staff.</footer>
    </main>
  );
}

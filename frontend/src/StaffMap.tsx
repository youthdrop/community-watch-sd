import { useEffect, useRef } from "react";
import L from "leaflet";
import type { AlertRecord } from "./api";

type Props = {
  alerts: AlertRecord[];
  selectedId: number | null;
  onSelect: (id: number) => void;
};

const statusColors: Record<string, string> = {
  new: "#b91c1c",
  assigned: "#b7791f",
  en_route: "#d97706",
  on_scene: "#2563eb",
  closed: "#6b7280",
};

export default function StaffMap({ alerts, selectedId, onSelect }: Props) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!elementRef.current || mapRef.current) return;

    const map = L.map(elementRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([32.7157, -117.1611], 11);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    window.setTimeout(() => map.invalidateSize(), 0);

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const visibleAlerts = alerts.filter((alert) => alert.status !== "closed");
    const bounds: L.LatLngExpression[] = [];

    visibleAlerts.forEach((alert) => {
      const selected = alert.id === selectedId;
      const marker = L.circleMarker([alert.latitude, alert.longitude], {
        radius: selected ? 12 : alert.status === "new" ? 10 : 8,
        color: "#ffffff",
        weight: selected ? 4 : 3,
        fillColor: statusColors[alert.status] || "#111827",
        fillOpacity: 1,
      });

      marker.bindTooltip(alert.approximate_address, {
        direction: "top",
        offset: [0, -8],
        opacity: 0.95,
      });
      marker.on("click", () => onSelect(alert.id));
      marker.addTo(layer);
      bounds.push([alert.latitude, alert.longitude]);
    });

    if (selectedId) {
      const selected = alerts.find((alert) => alert.id === selectedId);
      if (selected) map.flyTo([selected.latitude, selected.longitude], Math.max(map.getZoom(), 15), { duration: 0.65 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds as L.LatLngBoundsExpression, { padding: [32, 32], maxZoom: 14 });
    }
  }, [alerts, selectedId, onSelect]);

  return <div ref={elementRef} className="staff-map" aria-label="Live police-presence alert map" />;
}

import L from "leaflet";
import { useEffect, useRef } from "react";

interface Props {
  latitude: number;
  longitude: number;
  onMove: (latitude: number, longitude: number) => void;
}

const icon = L.divIcon({
  className: "custom-pin",
  html: '<div class="pin-dot"></div>',
  iconSize: [38, 38],
  iconAnchor: [19, 38],
});

export default function PinMap({ latitude, longitude, onMove }: Props) {
  const elementRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!elementRef.current || mapRef.current) return;
    const map = L.map(elementRef.current, { zoomControl: true }).setView([latitude, longitude], 17);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    const marker = L.marker([latitude, longitude], { draggable: true, icon }).addTo(map);
    marker.on("dragend", () => {
      const next = marker.getLatLng();
      onMove(next.lat, next.lng);
    });
    map.on("click", (event) => {
      marker.setLatLng(event.latlng);
      onMove(event.latlng.lat, event.latlng.lng);
    });
    mapRef.current = map;
    markerRef.current = marker;
    setTimeout(() => map.invalidateSize(), 0);
    return () => {
      marker.off();
      map.off();
      map.remove();
      markerRef.current = null;
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    markerRef.current?.setLatLng([latitude, longitude]);
    mapRef.current?.panTo([latitude, longitude]);
  }, [latitude, longitude]);

  return <div ref={elementRef} className="map" aria-label="Map with draggable police-presence pin" />;
}

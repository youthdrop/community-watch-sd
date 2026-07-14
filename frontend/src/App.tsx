import PublicReport from "./PublicReport";
import StaffDashboard from "./StaffDashboard";

export default function App() {
  return window.location.pathname.startsWith("/staff") ? <StaffDashboard /> : <PublicReport />;
}

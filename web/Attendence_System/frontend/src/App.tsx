import EmployeeApp from "./components/EmployeeApp";
import HrApp from "./components/hr/HrApp";

const HR_PREFIX = /^\/hr(\/|$)/;

export default function App() {
  if (HR_PREFIX.test(window.location.pathname)) return <HrApp />;
  return <EmployeeApp />;
}

// App.tsx — the Field Logger app IS the field surface: pair the phone once
// with the 6-digit code from the Sales Dashboard, then log client visits and
// daily expenses in the auto-detected district. Pairing, review and the customer
// book live in the Founder OS dashboard, not here.
import FieldApp from "./components/field/FieldApp";

export default function App() {
  return <FieldApp />;
}

import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Lobby from "@/pages/Lobby";
import Room from "@/pages/Room";

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Lobby />} />
        <Route path="/room/:id" element={<Room />} />
        <Route path="/profile" element={<div className="mx-auto max-w-3xl p-6 text-sm text-zinc-300">Profile - Coming Soon</div>} />
      </Routes>
    </Router>
  );
}

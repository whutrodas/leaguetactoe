import { Route, Routes } from "react-router";
import { Layout } from "./components/Layout.js";
import { Home } from "./pages/Home.js";
import { LobbyPage } from "./pages/LobbyPage.js";
import { NotFound } from "./pages/NotFound.js";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="l/:code" element={<LobbyPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

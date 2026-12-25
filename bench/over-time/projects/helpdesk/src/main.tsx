import { createRoot } from "react-dom/client";
import { httpApi } from "./api";
import { App } from "./App";

const place = document.getElementById("helpdesk");
if (place) {
  const { api = "/api", token = "" } = place.dataset;
  createRoot(place).render(<App api={httpApi(api, token)} />);
}

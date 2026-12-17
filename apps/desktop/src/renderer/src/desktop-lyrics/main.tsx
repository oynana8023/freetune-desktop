import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DeskLyrics } from "./DeskLyrics";
import "./lyrics.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DeskLyrics />
  </StrictMode>
);

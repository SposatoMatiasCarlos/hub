import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import "@fontsource-variable/onest/index.css";
import "./index.css";
import App from "./App.tsx";
import {raiseSun} from "./boot/boot.ts";

raiseSun(0.25);

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <App/>
    </StrictMode>,
);

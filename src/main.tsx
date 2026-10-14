import { createRoot } from "react-dom/client"

import "./bridge"
import { StudioBoard } from "./studio-app"

createRoot(document.getElementById("root")!).render(<StudioBoard />)

import { HashRouter } from "react-router-dom"
import { Shell } from "./pages/Shell.tsx"
import { StoreProvider } from "./state/store.tsx"

export default function App() {
  return (
    <StoreProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </StoreProvider>
  )
}

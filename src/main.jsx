import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";

// O link do treino (#treino/código) abre no celular da equipe, sem login.
// Ele é decidido aqui, antes do painel: quem recebe o link não passa pela
// tela de entrada, e o painel não é nem baixado no celular dela.
const App = lazy(() => import("./App.jsx"));
const TreinoPublico = lazy(() => import("./modules/TreinoPublico.jsx"));
const lerToken = () => (window.location.hash.match(/^#\/?treino\/([A-Za-z0-9]{16,64})$/) || [])[1] || null;
const token = lerToken();

// Tocar no link com o painel já aberto (ou o contrário) só muda o endereço;
// sem recarregar, a tela antiga continuaria no lugar.
window.addEventListener("hashchange", () => { if (lerToken() !== token) window.location.reload(); });

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      {token ? <TreinoPublico token={token} /> : <App />}
    </Suspense>
  </React.StrictMode>
);

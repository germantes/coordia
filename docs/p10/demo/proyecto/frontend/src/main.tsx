import React from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import App from './App.js';
import PasswordRecovery from './PasswordRecovery.js';

const pathname = window.location.pathname;
const screen = pathname === '/recuperar-contrasena' ? <PasswordRecovery action="request" /> :
  pathname === '/restablecer-contrasena' ? <PasswordRecovery action="confirm" /> : <App />;

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {screen}
  </React.StrictMode>,
);

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import PrototypeShell from './prototype-shell/PrototypeShell';
import './styles/global.css';

// PROTOTYPE: ?prototype=shell swaps in the throwaway shell mock
const proto = new URLSearchParams(location.search).get('prototype') === 'shell';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{proto ? <PrototypeShell /> : <App />}</React.StrictMode>
);

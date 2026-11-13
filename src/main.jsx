import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './pages/App.jsx';
import AuthGate from './auth/AuthGate.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(<React.StrictMode><AuthGate><App /></AuthGate></React.StrictMode>);

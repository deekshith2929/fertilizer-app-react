import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Sprout, AlertCircle, LogOut } from 'lucide-react';
import { apiRequest, clearIdToken, setIdToken } from '../lib/api.js';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

export default function AuthGate({ children }) {
  const buttonRef = useRef(null);
  const [identityReady, setIdentityReady] = useState(false);
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) {
      setError('Google OAuth client ID is not configured. Add VITE_GOOGLE_CLIENT_ID to .env.local.');
      return;
    }
    let cancelled = false;
    const renderButton = () => {
      if (cancelled || !window.google?.accounts?.id || !buttonRef.current) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async (response) => {
          setBusy(true);
          setError('');
          try {
            setIdToken(response.credential);
            const profile = await apiRequest('authenticate');
            setUser(profile);
          } catch (e) {
            clearIdToken();
            setError(e.message || 'Google sign-in failed.');
          } finally {
            setBusy(false);
          }
        },
        auto_select: false,
        cancel_on_tap_outside: true
      });
      buttonRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(buttonRef.current, {
        type: 'standard', theme: 'outline', size: 'large', text: 'signin_with',
        shape: 'rectangular', width: Math.min(320, buttonRef.current.clientWidth || 320)
      });
      setIdentityReady(true);
    };

    if (window.google?.accounts?.id) renderButton();
    else {
      let script = document.querySelector('script[data-google-identity]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.googleIdentity = 'true';
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderButton);
      script.addEventListener('error', () => setError('Could not load Google sign-in. Check your internet connection.'));
      const timer = window.setInterval(() => {
        if (window.google?.accounts?.id) { window.clearInterval(timer); renderButton(); }
      }, 250);
      return () => { cancelled = true; window.clearInterval(timer); script.removeEventListener('load', renderButton); };
    }
    return () => { cancelled = true; };
  }, []);

  function signOut() {
    clearIdToken();
    setUser(null);
    setError('');
    if (window.google?.accounts?.id) window.google.accounts.id.disableAutoSelect();
  }

  if (user) return <>
    <div className="authUserBar"><span><ShieldCheck size={15}/> {user.email} · {user.role}</span><button onClick={signOut}><LogOut size={14}/> Sign out</button></div>
    {children}
  </>;

  return <main className="authPage">
    <section className="authCard">
      <div className="authBrand"><span><Sprout size={26}/></span><div><b>Fertilizer Price Desk</b><small>Secure workspace</small></div></div>
      <div className="authIcon"><ShieldCheck size={25}/></div>
      <h1>Sign in to continue</h1>
      <p>Use a Google account that has been added to the AuthorizedUsers sheet and marked ACTIVE.</p>
      <div className="googleButtonWrap" ref={buttonRef}/>
      {busy && <p className="authStatus">Verifying your account…</p>}
      {error && <div className="authError"><AlertCircle size={16}/><span>{error}</span></div>}
      {!identityReady && !error && <p className="authStatus">Loading Google sign-in…</p>}
      <small className="authFootnote">Access is checked by the Google Apps Script API. Sheet sharing alone does not grant application access.</small>
    </section>
  </main>;
}

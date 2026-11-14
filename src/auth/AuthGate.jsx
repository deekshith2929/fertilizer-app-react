import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Sprout, AlertCircle, LogOut } from 'lucide-react';
import { apiRequest, clearIdToken, setGuestMode, setHideImportApprovalDirectUrl, setIdToken } from '../lib/api.js';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

export default function AuthGate({ children }) {
  const buttonRef = useRef(null);
  const [identityReady, setIdentityReady] = useState(false);
  const [configLoading, setConfigLoading] = useState(true);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [loginRequired, setLoginRequired] = useState(true);
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let cleanupGoogle = () => {};
    async function initializeGate() {
      try {
        const config = await apiRequest('getAppConfig');
        if (typeof config?.loginRequired !== 'boolean') {
          throw new Error('The Apps Script returned an invalid login configuration.');
        }
        if (cancelled) return;
        setLoginRequired(config.loginRequired);
        setHideImportApprovalDirectUrl(config.hideImportApprovalDirectUrl !== false);
        setConfigLoaded(true);
        if (!config.loginRequired) {
          setGuestMode(true);
          setConfigLoading(false);
          return;
        }
        setConfigLoading(false);
        if (!GOOGLE_CLIENT_ID) {
          setError('Google OAuth client ID is not configured. Add VITE_GOOGLE_CLIENT_ID to .env.local.');
          return;
        }

        const renderButton = () => {
          if (cancelled || !window.google?.accounts?.id || !buttonRef.current) return;
          window.google.accounts.id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: async response => {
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

        if (window.google?.accounts?.id) {
          renderButton();
        } else {
          let script = document.querySelector('script[data-google-identity]');
          if (!script) {
            script = document.createElement('script');
            script.src = 'https://accounts.google.com/gsi/client';
            script.async = true;
            script.defer = true;
            script.dataset.googleIdentity = 'true';
            document.head.appendChild(script);
          }
          const handleLoad = () => renderButton();
          const handleError = () => setError('Could not load Google sign-in. Check your internet connection.');
          script.addEventListener('load', handleLoad);
          script.addEventListener('error', handleError);
          const timer = window.setInterval(() => {
            if (window.google?.accounts?.id) { window.clearInterval(timer); renderButton(); }
          }, 250);
          cleanupGoogle = () => {
            window.clearInterval(timer);
            script.removeEventListener('load', handleLoad);
            script.removeEventListener('error', handleError);
          };
        }
      } catch (e) {
        if (!cancelled) {
          setConfigLoading(false);
          setError(`Could not read LOGIN_REQUIRED from Apps Script (${e.message || 'request failed'}). Verify VITE_API_URL uses the deployed web app URL and deploy the latest Code.gs version with web app access enabled.`);
        }
      }
    }
    initializeGate();
    return () => { cancelled = true; cleanupGoogle(); };
  }, []);

  function signOut() {
    clearIdToken();
    setUser(null);
    setError('');
    if (window.google?.accounts?.id) window.google.accounts.id.disableAutoSelect();
  }

  if (!loginRequired && !configLoading && !error) return children;

  if (user) return <>
    <div className="authUserBar"><span><ShieldCheck size={15}/> {user.email} · {user.role}</span><button onClick={signOut}><LogOut size={14}/> Sign out</button></div>
    {children}
  </>;

  return <main className="authPage">
    <section className="authCard">
      <div className="authBrand"><span><Sprout size={26}/></span><div><b>Fertilizer Price Desk</b><small>Secure workspace</small></div></div>
      <div className="authIcon"><ShieldCheck size={25}/></div>
      <h1>{configLoading ? 'Loading workspace' : configLoaded ? 'Sign in to continue' : 'Workspace unavailable'}</h1>
      <p>{configLoaded ? 'Use a Google account that has been added to the AuthorizedUsers sheet and marked ACTIVE.' : 'The app cannot determine whether sign-in is required until it can reach the spreadsheet configuration.'}</p>
      {configLoaded && loginRequired && <div className="googleButtonWrap" ref={buttonRef}/>}
      {busy && <p className="authStatus">Verifying your account…</p>}
      {error && <div className="authError"><AlertCircle size={16}/><span>{error}</span></div>}
      {!error && (configLoading || (loginRequired && !identityReady)) && <p className="authStatus">{configLoading ? 'Checking spreadsheet login setting…' : 'Loading Google sign-in…'}</p>}
      <small className="authFootnote">Access is checked by the Google Apps Script API. Sheet sharing alone does not grant application access.</small>
    </section>
  </main>;
}

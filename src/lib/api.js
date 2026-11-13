const API_URL = import.meta.env.VITE_API_URL;
let currentIdToken = '';

export function setIdToken(token) { currentIdToken = token || ''; }
export function clearIdToken() { currentIdToken = ''; }

export async function apiRequest(action, payload = {}) {
  if (!API_URL) throw new Error('Google Apps Script API URL is not configured. Set VITE_API_URL in .env.local.');
  if (!currentIdToken) throw new Error('Please sign in with your authorized Google account.');
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, idToken: currentIdToken, ...payload }),
    redirect: 'follow'
  });
  if (!response.ok) throw new Error(`API request failed (${response.status})`);
  const result = await response.json();
  if (!result.ok) throw new Error(result.error || 'API returned an error');
  return result.data;
}

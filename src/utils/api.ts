// Central secure API client with Authorization header injection
const AUTH_TOKEN_KEY = 'telepulse_auth_token';

export function getApiBaseUrl(): string {
  return localStorage.getItem('telepulse_api_url') || (import.meta as any).env?.VITE_API_URL || '';
}

export function setApiBaseUrl(url: string): void {
  if (!url) {
    localStorage.removeItem('telepulse_api_url');
  } else {
    localStorage.setItem('telepulse_api_url', url.replace(/\/+$/, ''));
  }
}

export function getAuthToken(): string | null {
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAuthToken(token: string): void {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function removeAuthToken(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
}

export async function secureFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init.headers || {});

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const baseUrl = getApiBaseUrl();
  const targetUrl = input.startsWith('http')
    ? input
    : baseUrl
    ? `${baseUrl}${input.startsWith('/') ? input : `/${input}`}`
    : input;

  const response = await fetch(targetUrl, {
    ...init,
    headers,
  });

  if (response.status === 401) {
    removeAuthToken();
    // Dispatch custom event to notify App
    window.dispatchEvent(new CustomEvent('auth_unauthorized'));
  }

  return response;
}


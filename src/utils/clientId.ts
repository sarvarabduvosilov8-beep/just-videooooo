const CLIENT_ID_KEY = 'kodlyric_client_id_v1';

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(CLIENT_ID_KEY, generated);
    return generated;
  } catch {
    return `u_session_${Math.random().toString(36).slice(2, 10)}`;
  }
}

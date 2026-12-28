import type {ProjectData} from '../types';

const PROJECTS_KEY = 'kodlyric_studio_projects_v1';
const ACTIVE_PROJECT_KEY = 'kodlyric_studio_active_id_v1';
const DB_NAME = 'kodlyric_audio_store_v1';
const STORE_NAME = 'audio_blobs';

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveAudioBlob(projectId: string, blob: Blob): Promise<boolean> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (err) {
    console.warn('IndexedDB audio save failed:', err);
    return false;
  }
}

export async function loadAudioBlob(projectId: string): Promise<Blob | null> {
  try {
    const db = await openAudioDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(projectId);
      req.onsuccess = () => resolve((req.result as Blob | undefined) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch (err) {
    console.warn('IndexedDB audio load failed:', err);
    return null;
  }
}

export async function deleteAudioBlob(projectId: string): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('IndexedDB audio delete failed:', err);
  }
}

export async function saveBgImageBlob(projectId: string, blob: Blob): Promise<void> {
  await saveAudioBlob(`bg_${projectId}`, blob);
}

export async function loadBgImageBlob(projectId: string): Promise<Blob | null> {
  return loadAudioBlob(`bg_${projectId}`);
}

export async function deleteBgImageBlob(projectId: string): Promise<void> {
  await deleteAudioBlob(`bg_${projectId}`);
}

export async function saveLogoBlob(projectId: string, blob: Blob): Promise<void> {
  await saveAudioBlob(`logo_${projectId}`, blob);
}

export async function loadLogoBlob(projectId: string): Promise<Blob | null> {
  return loadAudioBlob(`logo_${projectId}`);
}

export async function deleteLogoBlob(projectId: string): Promise<void> {
  await deleteAudioBlob(`logo_${projectId}`);
}

export function loadSavedProjects(): ProjectData[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed as ProjectData[];
  } catch {
    return [];
  }
}

export function persistProjects(projects: ProjectData[]): void {
  try {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
  } catch (err) {
    console.warn('localStorage save failed:', err);
  }
}

export function loadActiveProjectId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function persistActiveProjectId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_PROJECT_KEY, id);
  } catch {
    // ignore storage errors
  }
}

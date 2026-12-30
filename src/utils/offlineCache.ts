import type { AppConfig, AppNotification, Donation, Lecture, Post, UserProfile } from '../types';

const CACHE_KEY = 'al_hemak_offline_cache_v1';

export interface OfflineSnapshot {
  posts: Post[];
  donations: Donation[];
  lectures: Lecture[];
  notifications: AppNotification[];
  users?: UserProfile[];
  config?: AppConfig;
  savedAt: string;
}

export function saveOfflineSnapshot(snapshot: Omit<OfflineSnapshot, 'savedAt'>): void {
  try {
    const payload: OfflineSnapshot = {
      ...snapshot,
      // Never store confidential ID card previews or contact details inside the offline cache
      users: snapshot.users?.map((u) => ({
        ...u,
        idCardImage: undefined,
        password: undefined,
        email: '',
        phone: undefined,
      })),
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadOfflineSnapshot(): OfflineSnapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineSnapshot;
  } catch {
    return null;
  }
}

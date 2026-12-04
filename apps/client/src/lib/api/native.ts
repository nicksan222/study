import { invoke, isTauri } from '@tauri-apps/api/core';

/** The desktop host owns a private server on a random port; browsers reach it through their origin. */
export async function serverUrl(): Promise<string> {
  if (!isTauri()) return window.location.origin;

  const connection = await invoke<{ baseUrl: string }>('server_connection');

  return connection.baseUrl;
}

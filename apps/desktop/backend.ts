import { remote } from '@study/client/backend';
import { invoke, isTauri } from '@tauri-apps/api/core';

/** The shell runs a private server on a random port; browser development reaches it through the page. */
export default remote(async () =>
  isTauri() ? (await invoke<{ baseUrl: string }>('server_connection')).baseUrl : location.origin
);

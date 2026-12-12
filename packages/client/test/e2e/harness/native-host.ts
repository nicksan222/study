import type { BrowserContext } from 'playwright';

/** The fixed values the native-only settings rows present. */
export type NativeHost = {
  version: string;
  diagnosticLog: string;
};

/**
 * Makes the browser client present the settings rows that only the desktop shell shows, such as
 * updates and the diagnostic log, by answering their native commands with fixed values. It
 * establishes how those rows look, not native behaviour: the shell, its updater and its log are
 * never exercised, and need native inspection. RPC still reaches the real web stack; any other
 * native command fails loudly.
 */
export async function emulateNativeHost(context: BrowserContext, host: NativeHost) {
  await context.addInitScript((native: NativeHost) => {
    let callbacks = 0;
    const commands: Record<string, () => unknown> = {
      server_connection: () => ({ baseUrl: window.location.origin }),
      report_server_connected: () => null,
      diagnostic_log: () => native.diagnosticLog,
      desktop_update_status: () => ({ version: native.version, supported: true }),
      check_for_update: () => null,
      set_desktop_update_menu: () => null,
      'plugin:event|listen': () => ++callbacks,
      'plugin:event|unlisten': () => null
    };

    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
      __TAURI_INTERNALS__: {
        metadata: {
          currentWindow: { label: 'main' },
          currentWebview: { windowLabel: 'main', label: 'main' }
        },
        transformCallback: () => ++callbacks,
        unregisterCallback: () => {},
        invoke: async (command: string) => {
          const answer = commands[command];

          if (!answer) throw new Error(`The emulated desktop host has no ${command} command`);

          return answer();
        }
      }
    });
  }, host);
}

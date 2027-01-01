// Which native host serves this interface. The answer comes from the runtime
// that loaded the page, never from a request or stored value.
export type HostKind = 'desktop' | 'android';

export function hostKind(): HostKind {
  return '__TAURI_INTERNALS__' in globalThis ? 'android' : 'desktop';
}

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** The in-process bridge is loaded only inside the mobile app. */
export async function nativeInvoke(): Promise<Invoke> {
  return (await import('@tauri-apps/api/core')).invoke;
}

export interface NativeRoute { command: string; body: boolean }

// One fixed native command per local route. A path that is not listed here
// cannot be sent; there is no generic command and no URL parameter.
export const NATIVE_ROUTES: Readonly<Record<string, NativeRoute>> = Object.freeze({
  '/api/about': { command: 'about', body: false },
  '/api/session': { command: 'local_session', body: false },
  '/api/logout': { command: 'end_session', body: true },
  '/api/application/quit': { command: 'close_app', body: true },
  '/api/catalog': { command: 'catalog', body: false },
  '/api/vehicles': { command: 'vehicles', body: false },
  '/api/account': { command: 'account', body: false },
  '/api/account/vault': { command: 'account_vault', body: false },
  '/api/account/remember': { command: 'account_remember', body: true },
  '/api/account/login': { command: 'account_login', body: true },
  '/api/account/otp': { command: 'account_otp', body: true },
  '/api/account/otp/resend': { command: 'account_resend', body: true },
  '/api/account/logout': { command: 'account_logout', body: true },
  '/api/validate': { command: 'validate', body: true },
  '/api/execute': { command: 'execute', body: true },
  '/api/catalog/admit': { command: 'admit_document', body: true },
  '/api/commands/prepare': { command: 'prepare_command', body: true },
  '/api/commands/execute': { command: 'execute_command', body: true },
  '/api/telemetry': { command: 'telemetry_snapshot', body: false },
  '/api/telemetry/start': { command: 'telemetry_start', body: true },
  '/api/telemetry/stop': { command: 'telemetry_stop', body: true },
});

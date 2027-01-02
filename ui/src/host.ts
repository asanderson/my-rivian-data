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

// Recovery wording differs by host: the desktop app is relaunched from its
// executable; the Android app opens a new local session in place.
export const COPY = {
  desktop: {
    expired: 'Your session has expired. Relaunch My Rivian Data to continue.',
    expiredAtStart: 'Your session has expired. Relaunch My Rivian Data and use the page it opens.',
    startFailed: 'We could not open your workspace. Keep the app running and try relaunching it.',
    ended: 'Relaunch My Rivian Data to open your workspace again.',
    closed: 'Relaunch My Rivian Data to open your workspace again.',
    closeFailed: 'The app did not confirm that it stopped. Stop it in its terminal, then relaunch My Rivian Data to open a fresh workspace.',
    endFailed: 'We could not end the session. Try again, or stop the app in its terminal.',
    disconnectFailed: 'We could not disconnect. Stop the app to clear your account session, or try again.',
    fatal: 'Close this page and relaunch My Rivian Data to start a fresh session.',
    retry: 'Close this page and relaunch My Rivian Data to try again.',
    storeEndRetry: 'Your workspace ended, but the protected credential store could not remove the saved sign-in. Unlock the credential store, relaunch the app, then choose End session again to remove the saved sign-in.',
    tooSlow: 'The local service took too long to respond. Check that the app is still running.',
    oversize: 'The local service returned a response larger than the supported limit.',
    sampleLoadFailed: 'Check that My Rivian Data is still running, then try again.',
  },
  android: {
    expired: 'Your session has expired. Choose Open a new session to continue.',
    expiredAtStart: 'Your session has expired. Choose Open a new session to continue.',
    startFailed: 'We could not open your workspace. Choose Open a new session, or close and reopen the app.',
    ended: 'Choose Open a new session to use the app again.',
    closed: 'Open My Rivian Data again to use it.',
    closeFailed: 'The app did not confirm that it closed. Swipe it away from recent apps, then open it again.',
    endFailed: 'We could not end the session. Try again, or swipe the app away from recent apps.',
    disconnectFailed: 'We could not disconnect. Close the app to clear your account session, or try again.',
    fatal: 'Close and reopen My Rivian Data to start a fresh session.',
    retry: 'Close and reopen My Rivian Data to try again.',
    storeEndRetry: 'Your workspace ended, but the protected credential store could not remove the saved sign-in. Unlock the device, open a new session, then choose End session again to remove the saved sign-in.',
    tooSlow: 'The app took too long to respond. Try again.',
    oversize: 'The app returned a response larger than the supported limit.',
    sampleLoadFailed: 'Try again. If it keeps failing, close and reopen the app.',
  },
} as const;
export type CopyKey = keyof typeof COPY.desktop;
export function copy(key: CopyKey): string { return COPY[hostKind()][key]; }

/** The interface needs WebAssembly and combined abort signals (Android System WebView 116 or newer). */
export function interfaceSupported(): boolean {
  return typeof WebAssembly === 'object' && typeof AbortSignal === 'function' && typeof AbortSignal.any === 'function';
}

// The desktop app sets no browser minimum, so only the mobile app refuses an old WebView.
export function showsWebViewNotice(): boolean { return hostKind() === 'android' && !interfaceSupported(); }

/** Live updates are foreground-only inside the mobile app. */
export function stopsLiveUpdatesWhenHidden(): boolean { return hostKind() === 'android'; }

// Two native errors tell a desktop owner how to relaunch or restart without a
// flag. Neither is possible inside the mobile app, and views show them verbatim.
const ANDROID_MESSAGES = new Map<string, string>([
  ['session_required', 'Your session has ended. Choose Open a new session to continue.'],
  ['demo_mode', 'Rivian account access is unavailable in sample mode. To sign in, open the app from its other icon, the one without (Sample) in its name.'],
]);
export function nativeMessage(code: string, message: string): string {
  return (hostKind() === 'android' ? ANDROID_MESSAGES.get(code) : undefined) ?? message;
}

/**
 * JavaScript bridge exposed by the Android WebView shell (WebAppBridge.java).
 * Undefined when the frontend runs in a normal browser or in the Spring Boot jar.
 */
export {}

declare global {
  interface AndroidBridge {
    /** Identifies the native shell so the API layer can use the on-device backend. */
    isAndroidApp(): boolean
    /**
     * Writes a base64-encoded file to Downloads/Savings Tracker and returns a
     * JSON string: `{"ok":true,"message":"Saved to ..."}` or `{"ok":false,...}`.
     */
    saveFile(filename: string, mimeType: string, base64Data: string): string
    /** Updates the Android status/navigation bar appearance to match the UI theme. */
    setTheme(mode: 'light' | 'dark'): void
  }

  interface Window {
    AndroidBridge?: AndroidBridge
  }
}

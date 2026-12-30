import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // IMPORTANT (before first Play Store release):
  // Change appId to a unique reverse-domain you own (e.g. 'in.merahi.mone' or 'com.sharmajitech.mone').
  // Once uploaded to Google Play, appId can NEVER be changed for that app listing.
  appId: 'com.mone.app',
  appName: 'mOne',
  webDir: 'www',
  server: {
    androidScheme: 'https',
    // Only allow internal webview navigation to mOne itself.
    // External links should open in the system browser via rel="noopener noreferrer".
    allowNavigation: []
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#166534'
  }
};

export default config;
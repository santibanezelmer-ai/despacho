import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.bomberos.monitor',
  appName: 'Operix Dispatch',
  webDir: 'dist',
  bundledWebRuntime: false,
  plugins: {
    // iOS: APNs presents foreground remote notifications natively (banner + bundled .caf tone).
    PushNotifications: { presentationOptions: ['alert', 'sound', 'badge'] },
  },
};

export default config;
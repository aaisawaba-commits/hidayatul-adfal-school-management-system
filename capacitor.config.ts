import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hidayatuladfal.school',
  appName: 'Hidayatul Adfal',
  webDir: 'dist',
  server: {
    url: 'https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/',
    cleartext: false,
    androidScheme: 'https',
  },
};

export default config;

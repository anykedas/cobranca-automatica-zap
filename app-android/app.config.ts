import { existsSync } from 'node:fs';
import type { ExpoConfig } from 'expo/config';

export default ({ config }: { config: ExpoConfig }): ExpoConfig => ({
  ...config,
  android: {
    ...config.android,
    ...(existsSync('./firebase/google-services.json') ? { googleServicesFile: './firebase/google-services.json' } : {})
  }
});

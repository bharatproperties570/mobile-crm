/**
 * Dynamic Expo application config extending app.json.
 * Injects Google Maps Android SDK configuration solely from build/runtime environment
 * variables (EAS Secrets / untracked .env) so no Google API keys are committed to source control.
 */
module.exports = ({ config }) => {
  const env = process.env;
  const androidMapsKey =
    (env['EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY'] || '').trim() ||
    (env['EXPO_PUBLIC_GOOGLE_MAPS_API_KEY'] || '').trim();

  if (!androidMapsKey) {
    return config;
  }

  return {
    ...config,
    android: {
      ...(config.android || {}),
      config: {
        ...(config.android?.config || {}),
        googleMaps: {
          ...(config.android?.config?.googleMaps || {}),
          apiKey: androidMapsKey,
        },
      },
    },
  };
};

import fs from 'fs';
import path from 'path';

describe('WP4 — Google Maps Configuration Security (No Hardcoded Secrets)', () => {
  const originalEnv = process.env;
  const appJsonPath = path.join(__dirname, '../../app.json');
  const appConfigPath = path.join(__dirname, '../../app.config.js');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY;
    delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('does not commit hardcoded Google Maps API keys anywhere in app.json', () => {
    const raw = fs.readFileSync(appJsonPath, 'utf8');
    expect(raw).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
    expect(appJson?.expo?.android?.config?.googleMaps?.apiKey).toBeUndefined();
  });

  it('omits android.config.googleMaps when environment variables are absent and injects from env when set', () => {
    const buildConfig = require(appConfigPath);
    const withoutEnv = buildConfig({ config: { ...appJson.expo } });
    expect(withoutEnv?.android?.config?.googleMaps?.apiKey).toBeUndefined();

    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = 'test-places-and-maps-key';
    const withSharedEnv = buildConfig({ config: { ...appJson.expo } });
    expect(withSharedEnv?.android?.config?.googleMaps?.apiKey).toBe('test-places-and-maps-key');

    process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY = 'test-android-restricted-key';
    const withAndroidSpecificEnv = buildConfig({ config: { ...appJson.expo } });
    expect(withAndroidSpecificEnv?.android?.config?.googleMaps?.apiKey).toBe(
      'test-android-restricted-key'
    );
  });

  it('redacts key query parameters in GooglePlacesAutocompleteFixed logs', () => {
    const placesSrc = fs.readFileSync(
      path.join(__dirname, '../../components/GooglePlacesAutocompleteFixed.js'),
      'utf8'
    );
    expect(placesSrc).toContain('$1[REDACTED]');
    expect(placesSrc).not.toContain("console.log('GooglePlaces Response Data:'");
  });
});

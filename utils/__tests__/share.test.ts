import { Alert, Platform, Share } from 'react-native';
import { shareContent } from '../share';

describe('shareContent cross-platform helper', () => {
    const originalPlatformOS = Platform.OS;
    const originalNavigator = globalThis.navigator;

    let alertSpy: jest.SpyInstance;
    let shareSpy: jest.SpyInstance;

    beforeEach(() => {
        jest.clearAllMocks();
        alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
        shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as any);
    });

    afterEach(() => {
        Object.defineProperty(Platform, 'OS', { value: originalPlatformOS, configurable: true });
        Object.defineProperty(globalThis, 'navigator', { value: originalNavigator, configurable: true });
        alertSpy.mockRestore();
        shareSpy.mockRestore();
    });

    it('falls back to clipboard and Alert on web when navigator.share is unavailable instead of throwing Share unsupported', async () => {
        Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
        const writeText = jest.fn().mockResolvedValue(undefined);
        Object.defineProperty(globalThis, 'navigator', {
            value: { clipboard: { writeText } },
            configurable: true,
        });

        const ok = await shareContent({ title: 'Lead Details', message: 'Unit 101 • Sector 17' });

        expect(ok).toBe(true);
        expect(shareSpy).not.toHaveBeenCalled();
        expect(writeText).toHaveBeenCalledWith('Unit 101 • Sector 17');
        expect(alertSpy).toHaveBeenCalledWith(
            'Lead Details',
            expect.stringContaining('Copied to clipboard for sharing:')
        );
    });

    it('uses native Share.share on iOS/Android', async () => {
        Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });

        const ok = await shareContent({ title: 'Property Details', message: 'Plot 42' });

        expect(ok).toBe(true);
        expect(shareSpy).toHaveBeenCalledWith({ title: 'Property Details', message: 'Plot 42' });
    });
});

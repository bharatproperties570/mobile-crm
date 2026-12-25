import { Alert, Platform, Share } from 'react-native';

export interface ShareTextOptions {
    title?: string;
    message: string;
    url?: string;
}

/**
 * Cross-platform share helper that delegates to native `Share.share` on iOS/Android
 * and cleanly falls back to `navigator.share` or clipboard copy + Alert on Web browsers
 * where `react-native-web` rejects with "Share is not supported in this browser".
 */
export async function shareContent({ title, message, url }: ShareTextOptions): Promise<boolean> {
    if (Platform.OS !== 'web') {
        try {
            await Share.share({ title, message, ...(url ? { url } : {}) });
            return true;
        } catch (err: any) {
            if (err?.name !== 'AbortError') {
                Alert.alert('Share Error', err?.message || 'Unable to share content.');
            }
            return false;
        }
    }

    const nav: any = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.share === 'function') {
        try {
            await nav.share({ title, text: message, ...(url ? { url } : {}) });
            return true;
        } catch (err: any) {
            if (err?.name === 'AbortError') {
                return false;
            }
            // Fall through to clipboard fallback when browser rejects navigator.share
        }
    }

    const textToCopy = url && !message.includes(url) ? `${message}\n${url}` : message;
    let copied = false;
    try {
        if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
            await nav.clipboard.writeText(textToCopy);
            copied = true;
        }
    } catch {
        copied = false;
    }

    Alert.alert(
        title || 'Share Details',
        copied
            ? `Copied to clipboard for sharing:\n\n${textToCopy}`
            : textToCopy
    );
    return true;
}

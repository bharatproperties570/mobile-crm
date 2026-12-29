import React, { useState } from 'react';
import {
    Image,
    ImageProps,
    ImageSourcePropType,
    ImageStyle,
    Platform,
    StyleProp,
    StyleSheet,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface OptimizedImageProps extends Omit<ImageProps, 'source' | 'style'> {
    uri?: string | null;
    source?: ImageSourcePropType;
    style?: StyleProp<ImageStyle>;
    fallbackIcon?: keyof typeof Ionicons.glyphMap;
    fallbackIconSize?: number;
    fallbackColor?: string;
}

const WEBP_NEGOTIATION_HEADERS = {
    Accept: 'image/webp,image/*;q=0.8',
};

/**
 * Drop-in remote/local Image wrapper enabling:
 * 1. WebP content-negotiation (`Accept: image/webp`) on remote backend `/uploads` URLs.
 * 2. Native disk/memory cache hint (`cache: 'force-cache'`) where supported.
 * 3. Smooth cross-fade + clean fallback icon on missing or broken URLs.
 */
export default function OptimizedImage({
    uri,
    source,
    style,
    fallbackIcon = 'image-outline',
    fallbackIconSize = 24,
    fallbackColor = '#94A3B8',
    fadeDuration = 150,
    ...rest
}: OptimizedImageProps) {
    const [failed, setFailed] = useState(false);

    const resolvedSource: ImageSourcePropType | undefined = source
        ? source
        : uri && typeof uri === 'string' && uri.trim()
            ? {
                uri: uri.trim(),
                headers: WEBP_NEGOTIATION_HEADERS,
                ...(Platform.OS === 'ios' ? { cache: 'force-cache' as const } : {}),
            }
            : undefined;

    if (!resolvedSource || failed) {
        return (
            <View style={[styles.fallbackBox, style as any]}>
                <Ionicons name={fallbackIcon} size={fallbackIconSize} color={fallbackColor} />
            </View>
        );
    }

    return (
        <Image
            source={resolvedSource}
            style={style}
            fadeDuration={fadeDuration}
            onError={(e) => {
                setFailed(true);
                rest.onError?.(e);
            }}
            {...rest}
        />
    );
}

const styles = StyleSheet.create({
    fallbackBox: {
        backgroundColor: '#E2E8F0',
        alignItems: 'center',
        justifyContent: 'center',
    },
});

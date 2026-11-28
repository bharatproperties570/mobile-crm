import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Location from "expo-location";

export interface GpsSnapshot {
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
}

export function haversineDistanceMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export async function captureCurrentGps(): Promise<GpsSnapshot | null> {
    try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== "granted") {
            return null;
        }
        const pos = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
        });
        return {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy ?? null,
        };
    } catch {
        return null;
    }
}

export interface CapturedPhoto {
    uri: string;
    dataUrl: string;
}

export async function captureAndCompressPhoto(useCamera = true): Promise<CapturedPhoto | null> {
    try {
        if (useCamera) {
            const camPerm = await ImagePicker.requestCameraPermissionsAsync();
            if (!camPerm.granted) return null;
        }
        const pickerRes = useCamera
            ? await ImagePicker.launchCameraAsync({
                  mediaTypes: ImagePicker.MediaTypeOptions.Images,
                  quality: 0.7,
              })
            : await ImagePicker.launchImageLibraryAsync({
                  mediaTypes: ImagePicker.MediaTypeOptions.Images,
                  quality: 0.7,
              });

        if (pickerRes.canceled || !pickerRes.assets?.[0]?.uri) return null;

        const manipulated = await ImageManipulator.manipulateAsync(
            pickerRes.assets[0].uri,
            [{ resize: { width: 1200 } }],
            { compress: 0.45, format: ImageManipulator.SaveFormat.JPEG, base64: true }
        );

        return {
            uri: manipulated.uri,
            dataUrl: manipulated.base64
                ? `data:image/jpeg;base64,${manipulated.base64}`
                : manipulated.uri,
        };
    } catch {
        return null;
    }
}

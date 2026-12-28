import { getMapRegion, parseDealCoordinates } from '../mapCoordinates';

describe('mapCoordinates', () => {
    it('coerces string latitude/longitude from Deal or nested Inventory/Project safely', () => {
        expect(parseDealCoordinates({ latitude: '29.956128', longitude: '76.9013' })).toEqual({
            latitude: 29.956128,
            longitude: 76.9013,
        });

        expect(
            parseDealCoordinates({
                inventoryId: { latitude: '30.650386', longitude: '76.736538' },
            })
        ).toEqual({
            latitude: 30.650386,
            longitude: 76.736538,
        });

        expect(
            parseDealCoordinates({
                location: { type: 'Point', coordinates: ['76.8783', '29.9695'] },
            })
        ).toEqual({
            latitude: 29.9695,
            longitude: 76.8783,
        });

        // Falls back to Inventory address coordinates or Project context coordinates
        expect(
            parseDealCoordinates({
                address: { latitude: '29.9701', longitude: '76.8812' },
            })
        ).toEqual({
            latitude: 29.9701,
            longitude: 76.8812,
        });

        expect(
            parseDealCoordinates(
                { projectName: 'Skyline Enclave' },
                [{ _id: 'p1', name: 'Skyline Enclave', latitude: '30.650386', longitude: '76.736538' }]
            )
        ).toEqual({
            latitude: 30.650386,
            longitude: 76.736538,
        });
    });

    it('rejects [0, 0], NaN, empty strings, and out-of-range coordinates', () => {
        expect(parseDealCoordinates({ latitude: 0, longitude: 0 })).toBeNull();
        expect(parseDealCoordinates({ latitude: '', longitude: '' })).toBeNull();
        expect(parseDealCoordinates({ latitude: 'abc', longitude: '76.8' })).toBeNull();
        expect(parseDealCoordinates({ latitude: 120, longitude: 76.8 })).toBeNull();
        expect(parseDealCoordinates({ location: { coordinates: [0, 0] } })).toBeNull();
    });

    it('computes dynamic bounded region for mapped deals', () => {
        const region = getMapRegion([
            { latitude: 29.95, longitude: 76.85 },
            { latitude: 30.65, longitude: 76.73 },
        ]);
        expect(region.latitude).toBeCloseTo(30.3, 4);
        expect(region.longitude).toBeCloseTo(76.79, 4);
        expect(region.latitudeDelta).toBeGreaterThan(0.5);
        expect(region.longitudeDelta).toBeGreaterThan(0.1);
    });
});

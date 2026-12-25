import {
    resolveBuiltupSpecs,
    resolveLocationIntelligence,
    resolveUnitSpecs,
} from '../unitSpecs';

const CAT_ID = '64a100000000000000000001';
const SUB_ID = '64a100000000000000000002';
const UT_ID = '64a100000000000000000003';
const DIR_ID = '64a100000000000000000004';
const FAC_ID = '64a100000000000000000005';
const RW_ID = '64a100000000000000000006';
const SZ_ID = '64a100000000000000000007';
const BT_ID = '64a100000000000000000008';
const POS_ID = '64a100000000000000000009';
const FUR_ID = '64a100000000000000000010';
const CNT_ID = '64a100000000000000000011';
const ST_ID = '64a100000000000000000012';
const CTY_ID = '64a100000000000000000013';
const LOC_ID = '64a100000000000000000014';
const TEH_ID = '64a100000000000000000015';
const PO_ID = '64a100000000000000000016';
const PIN_ID = '64a100000000000000000017';
const AR_ID = '64a100000000000000000018';

describe('Web CRM Unit Specs, Dimensions & Scale, Builtup & Location Intelligence Resolvers', () => {
    const lookupMap: Record<string, string> = {
        [CAT_ID]: 'Residential',
        [SUB_ID]: 'Plot',
        [UT_ID]: 'Corner',
        [DIR_ID]: 'North East',
        [FAC_ID]: 'Park Facing',
        [RW_ID]: '40 Ft',
        [SZ_ID]: '10 Marla (250 Sq Yd)',
        [BT_ID]: 'Triple Storey',
        [POS_ID]: 'Ready to Move',
        [FUR_ID]: 'Semi Furnished',
        [CNT_ID]: 'India',
        [ST_ID]: 'Haryana',
        [CTY_ID]: 'Kurukshetra',
        [LOC_ID]: 'Sector 32',
        [TEH_ID]: 'Thanesar',
        [PO_ID]: 'Pipli',
        [PIN_ID]: '136118',
        [AR_ID]: 'Sector 32 Extension',
    };
    const getLookupValue = (_type: string, val: any) => {
        if (!val) return '—';
        if (typeof val === 'object') return val.lookup_value || val.name || '—';
        return lookupMap[String(val)] || String(val);
    };

    it('resolves Unit Specifications and Dimensions & Scale from inventory or linked Size master', () => {
        const specs = resolveUnitSpecs(
            {
                category: CAT_ID,
                subCategory: SUB_ID,
                unitType: UT_ID,
                direction: DIR_ID,
                facing: FAC_ID,
                roadWidth: RW_ID,
                ownership: 'Freehold',
                sizeConfig: SZ_ID,
                width: 30,
                length: 75,
                widthMetric: 'Feet',
                lengthMetric: 'Feet',
            },
            {
                sizes: [{ _id: SZ_ID, lookup_value: '10 Marla (250 Sq Yd)' }],
                getLookupValue,
            }
        );

        expect(specs.category).toBe('Residential');
        expect(specs.subCategory).toBe('Plot');
        expect(specs.unitType).toBe('Corner');
        expect(specs.direction).toBe('North East');
        expect(specs.facing).toBe('Park Facing');
        expect(specs.roadWidth).toBe('40 Ft');
        expect(specs.ownership).toBe('Freehold');
        expect(specs.dimensions.fullSizeText).toBe('Corner • Plot • 10 Marla (250 Sq Yd)');
        expect(specs.dimensions.formattedWidth).toBe('30 Ft.');
        expect(specs.dimensions.formattedLength).toBe('75 Ft.');
    });

    it('falls back cleanly to linkedInventory for Deals for Builtup and Location Intelligence', () => {
        const linkedInventory = {
            builtupType: BT_ID,
            possessionStatus: POS_ID,
            occupationDate: '2026-05-15T00:00:00.000Z',
            ageOfConstruction: '3 Years',
            furnishType: FUR_ID,
            furnishedItems: 'Modular Kitchen, Wardrobes, AC',
            builtupDetails: [
                { floor: 'Ground Floor', cluster: '2 BHK + Store', width: 30, length: 50, totalArea: 1500 },
            ],
            address: {
                country: CNT_ID,
                state: ST_ID,
                city: CTY_ID,
                location: LOC_ID,
                tehsil: TEH_ID,
                postOffice: PO_ID,
                pincode: PIN_ID,
                hNo: 'Plot 198',
                street: 'Main 40 Ft Road',
                area: AR_ID,
                lat: 29.9695,
                lng: 76.8783,
            },
        };

        const builtup = resolveBuiltupSpecs({}, { linkedInventory, getLookupValue });
        expect(builtup.hasAnyBuiltup).toBe(true);
        expect(builtup.builtupType).toBe('Triple Storey');
        expect(builtup.possessionStatus).toBe('Ready to Move');
        expect(builtup.ageOfConstruction).toBe('3 Years');
        expect(builtup.furnishType).toBe('Semi Furnished');
        expect(builtup.furnishedItems).toEqual(['Modular Kitchen', 'Wardrobes', 'AC']);
        expect(builtup.floors[0]).toMatchObject({
            floor: 'Ground Floor',
            cluster: '2 BHK + Store',
            width: '30 ft.',
            length: '50 ft.',
            totalArea: '1500 Sq.Ft.',
        });

        const loc = resolveLocationIntelligence({}, { linkedInventory, getLookupValue });
        expect(loc).toMatchObject({
            country: 'India',
            state: 'Haryana',
            city: 'Kurukshetra',
            location: 'Sector 32',
            tehsil: 'Thanesar',
            postOffice: 'Pipli',
            pincode: '136118',
            houseNumber: 'Plot 198',
            streetRoad: 'Main 40 Ft Road',
            area: 'Sector 32 Extension',
            hasValidCoords: true,
            lat: 29.9695,
            lng: 76.8783,
        });
        expect(loc.fullAddress).toBe('Sector 32, Thanesar, Pipli, Kurukshetra, Haryana, 136118 (India)');
    });
});

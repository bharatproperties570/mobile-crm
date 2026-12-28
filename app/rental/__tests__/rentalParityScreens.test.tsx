import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { hasRentalCapability } from '@/utils/permissions';
import RentalSearchMatchScreen from '../search-match';
import RentalTenanciesScreen from '../tenancies';
import RentalSettlementsScreen from '../settlements';
import RentalAgreementsComplianceScreen from '../agreements-compliance';
import * as rentalService from '@/services/rentalField.service';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
  useNavigation: () => ({ canGoBack: () => false }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true })),
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#F8FAFC',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    isAdmin: false,
    can: jest.fn(() => true),
    hasRentalCapability: jest.fn(() => true),
  }),
}));

jest.mock('@/services/rentalField.service', () => ({
  searchRentalProperties: jest.fn(),
  getRentalTenantLeads: jest.fn(),
  matchPropertiesForTenantLead: jest.fn(),
  compareRentalProperties: jest.fn(),
  shortlistRentalProperty: jest.fn(),
  removeShortlistedRentalProperty: jest.fn(),
  getAvailableRentalRms: jest.fn(),
  createRentalVisitBatch: jest.fn(),
  revealMaskedContact: jest.fn(),
  getTenancies: jest.fn(),
  getRentObligations: jest.fn(),
  createRentalTenancyBooking: jest.fn(),
  activateRentalTenancy: jest.fn(),
  terminateRentalTenancy: jest.fn(),
  getRentalTenancyLedger: jest.fn(),
  generateRentObligations: jest.fn(),
  recordManualRentalPayment: jest.fn(),
  getRentalSettlements: jest.fn(),
  getRentalSettlementEligibility: jest.fn(),
  createRentalSettlement: jest.fn(),
  approveRentalSettlement: jest.fn(),
  rejectRentalSettlement: jest.fn(),
  disburseRentalSettlement: jest.fn(),
  settleMaintenanceVendorPayable: jest.fn(),
  getRentalOwnerStatements: jest.fn(),
  generateRentalOwnerStatement: jest.fn(),
  approveRentalOwnerStatement: jest.fn(),
  getRentalAgreements: jest.fn(),
  createRentalAgreement: jest.fn(),
  transitionRentalAgreement: jest.fn(),
  getKycCases: jest.fn(),
  uploadRentalKycDocument: jest.fn(),
  reviewRentalKycCaseDecision: jest.fn(),
  getRentalPoliceVerifications: jest.fn(),
  createRentalPoliceVerification: jest.fn(),
  submitRentalPoliceVerification: jest.fn(),
  decideRentalPoliceVerification: jest.fn(),
}));

describe('Mobile Rental Parity RBAC & Screens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('enforces fail-closed RBAC for searchMatch, tenancies, settlements, and agreementsCompliance', () => {
    const deniedUser = {
      _id: 'u-denied',
      isAdmin: false,
      role: { name: 'Caller', moduleAccess: { rentals: { view: false } } },
      mobileCapabilities: { rentalField: { view: true, searchMatch: true } },
    };
    expect(hasRentalCapability(deniedUser, 'searchMatch')).toBe(false);
    expect(hasRentalCapability(deniedUser, 'tenancies')).toBe(false);
    expect(hasRentalCapability(deniedUser, 'settlements')).toBe(false);
    expect(hasRentalCapability(deniedUser, 'agreementsCompliance')).toBe(false);

    const rentalOpsUser = {
      _id: 'u-ops',
      isAdmin: false,
      role: { name: 'Rental Ops', moduleAccess: { rentals: { view: true, approve: true } } },
    };
    expect(hasRentalCapability(rentalOpsUser, 'searchMatch')).toBe(true);
    expect(hasRentalCapability(rentalOpsUser, 'tenancies')).toBe(true);
    expect(hasRentalCapability(rentalOpsUser, 'settlements')).toBe(true);
    expect(hasRentalCapability(rentalOpsUser, 'agreementsCompliance')).toBe(true);
  });

  it('renders RentalSearchMatchScreen and switches to Lead Fit Match scoring', async () => {
    (rentalService.searchRentalProperties as jest.Mock).mockResolvedValue([
      { propertyId: 'p1', projectName: 'DLF Camellias', unitNo: '12A', bhk: '4BHK', furnishing: 'Furnished', expectedRent: 250000, locality: 'Golf Course Rd', city: 'Gurugram' },
    ]);
    (rentalService.getRentalTenantLeads as jest.Mock).mockResolvedValue([
      { _id: 'l1', firstName: 'Rohan', lastName: 'Mehta', mobile: '9999999999' },
    ]);
    (rentalService.getAvailableRentalRms as jest.Mock).mockResolvedValue([{ _id: 'rm1', name: 'RM Priya' }]);
    (rentalService.matchPropertiesForTenantLead as jest.Mock).mockResolvedValue({
      matches: [{ propertyId: 'p1', projectName: 'DLF Camellias', unitNo: '12A', matchScore: 94, expectedRent: 250000 }],
      shortlistedPropertyIds: ['p1'],
    });

    const { getByText, findByText } = render(<RentalSearchMatchScreen />);
    await findByText(/DLF Camellias/);
    expect(getByText(/₹2,50,000\/mo/)).toBeTruthy();

    fireEvent.press(getByText('Lead Fit Match'));
    await waitFor(() => expect(rentalService.matchPropertiesForTenantLead).toHaveBeenCalledWith('l1'));
    await findByText('94% Fit');
  });

  it('renders RentalTenanciesScreen with GL liability figures and Rent Dues tab', async () => {
    (rentalService.getTenancies as jest.Mock).mockResolvedValue([
      {
        _id: 't1',
        tenancyNumber: 'TEN-2026-001',
        status: 'Active',
        monthlyRent: 45000,
        propertyId: { projectName: 'M3M Golfestate', unitNo: '802' },
        tenantLeadId: { firstName: 'Ananya' },
        financialSummary: { depositLiabilityHeld: 90000, ownerRentPayableHeld: 42750 },
      },
    ]);
    (rentalService.getRentObligations as jest.Mock).mockResolvedValue([
      { _id: 'ob1', obligationNumber: 'OB-01', periodKey: '2026-12', totalDueAmount: 45000, paidAmount: 0, balanceAmount: 45000, status: 'Pending', tenancyId: 't1' },
    ]);

    const { getByText, findByText } = render(<RentalTenanciesScreen />);
    await findByText('TEN-2026-001');
    expect(getByText(/Deposit Held \(2100\): ₹90,000/)).toBeTruthy();

    fireEvent.press(getByText(/Rent Dues \(1\)/));
    await findByText(/OB-01 • 2026-12/);
  });

  it('renders RentalSettlementsScreen Maker-Checker controls and Statements tab', async () => {
    (rentalService.getRentalSettlements as jest.Mock).mockResolvedValue([
      {
        _id: 'set1',
        settlementNumber: 'STL-2026-01',
        status: 'Pending Approval',
        grossRentPayableAllocated: 45000,
        brokerageDeducted: 2250,
        tdsDeducted: 0,
        netPayableToOwner: 42750,
        payoutDestination: { beneficiaryName: 'Vikram Singh', maskedAccountLast4: 'XXXX4421' },
      },
    ]);
    (rentalService.getRentalOwnerStatements as jest.Mock).mockResolvedValue([
      { _id: 'st1', statementNumber: 'OST-2026-12', periodKey: '2026-12', status: 'Draft', netPayableToOwner: 42750 },
    ]);
    (rentalService.getTenancies as jest.Mock).mockResolvedValue([{ _id: 't1', tenancyNumber: 'TEN-2026-001' }]);
    (rentalService.approveRentalSettlement as jest.Mock).mockResolvedValue({ status: 'Approved' });

    const { getByText, findByText } = render(<RentalSettlementsScreen />);
    await findByText('STL-2026-01');
    expect(getByText('Settle Vendor (2230)')).toBeTruthy();

    fireEvent.press(getByText('Checker Approve'));
    await waitFor(() => expect(rentalService.approveRentalSettlement).toHaveBeenCalledWith('set1'));

    fireEvent.press(getByText(/Statements \(1\)/));
    await findByText(/OST-2026-12/);
  });

  it('renders RentalAgreementsComplianceScreen across Agreements, KYC, and Police tabs', async () => {
    (rentalService.getRentalAgreements as jest.Mock).mockResolvedValue([
      { _id: 'agr1', agreementNumber: 'AGR-01', currentVersion: 1, lifecycleStage: 'Drafted', agreementType: 'Residential', commercialTerms: { monthlyRent: 45000 }, approved: { status: false } },
    ]);
    (rentalService.getKycCases as jest.Mock).mockResolvedValue([
      { _id: 'kyc1', kycNumber: 'KYC-01', overallStatus: 'In Review', tenantIdentityStatus: 'Uploaded', ownerIdentityStatus: 'Pending', documents: [{}] },
    ]);
    (rentalService.getRentalPoliceVerifications as jest.Mock).mockResolvedValue([
      { _id: 'pv1', caseNumber: 'POL-01', status: 'Pending', policeStationName: 'Sector 50', district: 'Gurugram' },
    ]);
    (rentalService.getTenancies as jest.Mock).mockResolvedValue([{ _id: 't1', tenancyNumber: 'TEN-2026-001' }]);

    const { getByText, findByText } = render(<RentalAgreementsComplianceScreen />);
    await findByText('AGR-01 (v1)');
    expect(getByText('Approve Draft')).toBeTruthy();

    fireEvent.press(getByText('KYC (1)'));
    await findByText('KYC-01');
    expect(getByText('Upload KYC Doc')).toBeTruthy();
    expect(getByText('Verify Case')).toBeTruthy();

    fireEvent.press(getByText('Police (1)'));
    await findByText('POL-01');
    expect(getByText('Record HarSamay Ref')).toBeTruthy();
  });
});

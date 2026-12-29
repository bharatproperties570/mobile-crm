import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, TouchableOpacity, View } from 'react-native';
import { DepartmentProvider, useDepartment } from '@/context/DepartmentContext';
import { canAccessTab } from '@/utils/permissions';
import { TABS_CONFIG } from '@/app/(tabs)/_layout';
import { LeadRentalMatchPanel } from '@/components/rental/LeadRentalMatchPanel';
import { ContactRentalTab } from '@/components/rental/ContactRentalTab';
import { InventoryRentalTab } from '@/components/rental/InventoryRentalTab';
import { BookingTenancyWorkspace } from '@/components/rental/BookingTenancyWorkspace';
import { AccountsRentalViews } from '@/components/rental/AccountsRentalViews';
import {
  approveRentalOwnerStatement,
  confirmMandateHeartbeat,
  getAvailableRentalRms,
  getExitSettlements,
  getHandovers,
  getInspections,
  getKycCases,
  getMaintenanceRequests,
  getMandates,
  getRentObligations,
  getRentalAgreements,
  getRentalOwnerStatements,
  getRentalPoliceVerifications,
  getRentalSettlementEligibility,
  getRentalSettlements,
  getRentalTenancyLedger,
  getTenancies,
  matchPropertiesForTenantLead,
  recordManualRentalPayment,
  shortlistRentalProperty,
  verifyOwnerBankProfile,
} from '@/services/rentalField.service';

const mockPush = jest.fn();
let mockAuthUser: any = {
  _id: 'u-rental',
  role: { name: 'Rental Officer', moduleAccess: { rentals: { view: true, approve: true } } },
  mobileCapabilities: { rentalField: { view: true, contactReveal: true } },
};

jest.mock('expo-router', () => ({
  Tabs: Object.assign(({ children }: any) => children, { Screen: () => null }),
  useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuthOptional: () => ({ user: mockAuthUser }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      textLight: '#64748B',
      textSecondary: '#475569',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/services/storage', () => ({
  storage: { getItem: jest.fn().mockResolvedValue(null), setItem: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('@/services/rentalField.service', () => ({
  matchPropertiesForTenantLead: jest.fn(() => Promise.resolve({ matches: [], shortlistedPropertyIds: [] })),
  getAvailableRentalRms: jest.fn(() => Promise.resolve([])),
  shortlistRentalProperty: jest.fn(() => Promise.resolve({ success: true })),
  removeShortlistedRentalProperty: jest.fn(() => Promise.resolve({ success: true })),
  compareRentalProperties: jest.fn(() => Promise.resolve([])),
  createRentalVisitBatch: jest.fn(() => Promise.resolve({})),
  revealMaskedContact: jest.fn(() => Promise.resolve({})),
  approveRentalOwnerStatement: jest.fn(() => Promise.resolve({})),
  generateRentalOwnerStatement: jest.fn(() => Promise.resolve({})),
  reviewRentalKycCaseDecision: jest.fn(() => Promise.resolve({})),
  sendRentalPortalInvite: jest.fn(() => Promise.resolve({})),
  upsertOwnerBankProfile: jest.fn(() => Promise.resolve({})),
  verifyOwnerBankProfile: jest.fn(() => Promise.resolve({})),
  confirmMandateHeartbeat: jest.fn(() => Promise.resolve({})),
  getMandates: jest.fn(() => Promise.resolve([])),
  getTenancies: jest.fn(() => Promise.resolve([])),
  getInspections: jest.fn(() => Promise.resolve([])),
  scheduleMandateInspection: jest.fn(() => Promise.resolve({})),
  getRentObligations: jest.fn(() => Promise.resolve([])),
  getRentalTenancyLedger: jest.fn(() => Promise.resolve(null)),
  getKycCases: jest.fn(() => Promise.resolve([])),
  getRentalPoliceVerifications: jest.fn(() => Promise.resolve([])),
  getRentalAgreements: jest.fn(() => Promise.resolve([])),
  getHandovers: jest.fn(() => Promise.resolve([])),
  getExitSettlements: jest.fn(() => Promise.resolve([])),
  getMaintenanceRequests: jest.fn(() => Promise.resolve([])),
  getRentalOwnerStatements: jest.fn(() => Promise.resolve([])),
  getRentalSettlementEligibility: jest.fn(() => Promise.resolve(null)),
  getRentalSettlements: jest.fn(() => Promise.resolve([])),
  createRentalSettlement: jest.fn(() => Promise.resolve({})),
  recordManualRentalPayment: jest.fn(() => Promise.resolve({})),
  activateRentalTenancy: jest.fn(() => Promise.resolve({})),
  generateRentObligations: jest.fn(() => Promise.resolve({})),
  terminateRentalTenancy: jest.fn(() => Promise.resolve({})),
  getMyIncentives: jest.fn(() => Promise.resolve({ items: [], summary: [] })),
  approveRentalSettlement: jest.fn(() => Promise.resolve({})),
  disburseRentalSettlement: jest.fn(() => Promise.resolve({})),
  settleMaintenanceVendorPayable: jest.fn(() => Promise.resolve({})),
}));

describe('Phase 2 — Mobile Core Rental Embedding', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  });

  it('DepartmentContext defaults rental-only roles to Rental and removes rental-field bottom tab while exposing accounts', () => {
    const tabNames = TABS_CONFIG.map((t) => t.name);
    expect(tabNames).toContain('accounts');
    expect(tabNames).not.toContain('rental-field');
    expect(canAccessTab(mockAuthUser, 'accounts')).toBe(true);

    function DeptProbe() {
      const { currentDept, setDepartment } = useDepartment();
      return (
        <View>
          <Text testID="dept-val">{currentDept}</Text>
          <TouchableOpacity testID="set-all" onPress={() => setDepartment('All')}>
            <Text>All</Text>
          </TouchableOpacity>
        </View>
      );
    }

    const { getByTestId } = render(
      <DepartmentProvider>
        <DeptProbe />
      </DepartmentProvider>
    );
    expect(getByTestId('dept-val').props.children).toBe('Rental');
    fireEvent.press(getByTestId('set-all'));
    expect(getByTestId('dept-val').props.children).toBe('All');
  });

  it('LeadRentalMatchPanel matches properties and toggles Shortlist cleanly inside Core Lead Detail', async () => {
    (matchPropertiesForTenantLead as jest.Mock).mockResolvedValueOnce({
      matches: [{ propertyId: 'prop-1', projectName: 'DLF Phase 5', unitNo: 'B-202', expectedRent: 42000, fitScore: 93 }],
      shortlistedPropertyIds: [],
    });
    (getAvailableRentalRms as jest.Mock).mockResolvedValueOnce([{ _id: 'rm-1', fullName: 'RM Kabir' }]);
    (shortlistRentalProperty as jest.Mock).mockResolvedValueOnce({ success: true });

    const { findByText } = render(
      <LeadRentalMatchPanel
        leadId="lead-1"
        lead={{ firstName: 'Rohan' }}
        isDark={false}
        cardBg="#fff"
        borderColor="#e2e8f0"
        textColor="#0f172a"
        mutedColor="#64748b"
      />
    );

    expect(await findByText(/DLF Phase 5 #B-202/)).toBeTruthy();
    fireEvent.press(await findByText('Shortlist'));
    await waitFor(() => expect(shortlistRentalProperty).toHaveBeenCalledWith('lead-1', 'prop-1', expect.any(String)));
  });

  it('ContactRentalTab opens linked Deal from Mandate and triggers Verify Bank & Statement Approve', async () => {
    (verifyOwnerBankProfile as jest.Mock).mockResolvedValueOnce({ verificationStatus: 'Verified' });
    (approveRentalOwnerStatement as jest.Mock).mockResolvedValueOnce({ approvalStatus: 'Approved' });

    const { getByText } = render(
      <ContactRentalTab
        contactId="c-1"
        onRefresh={jest.fn()}
        rentalSummary={{
          mandates: [{ _id: 'm1', dealId: { _id: 'deal-99' }, mandateType: 'Exclusive', status: 'Active', expectedRent: 50000 }],
          tenancies: [],
          statements: [{ _id: 'st-1', statementNumber: 'ST-01', periodKey: '2026-06', closingBalance: 45000, approvalStatus: 'Draft' }],
          kycCases: [],
          bankProfile: { beneficiaryName: 'Mr Owner', maskedAccountLast4: 'XXXX1234', ifscCode: 'HDFC0001234', verificationStatus: 'Pending' },
        }}
      />
    );

    fireEvent.press(getByText('Open Deal →'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/deal-detail', params: { id: 'deal-99' } });

    fireEvent.press(getByText('Verify Bank'));
    await waitFor(() => expect(verifyOwnerBankProfile).toHaveBeenCalledWith('c-1', 'Verified', false));

    fireEvent.press(getByText('Approve'));
    await waitFor(() => expect(approveRentalOwnerStatement).toHaveBeenCalledWith('st-1'));
  });

  it('InventoryRentalTab confirms 72h Heartbeat directly inside Core Inventory Detail', async () => {
    (getMandates as jest.Mock).mockResolvedValueOnce([{ _id: 'mandate-77', dealId: 'deal-77', mandateType: 'Exclusive', status: 'Active', expectedRent: 36000 }]);
    (getTenancies as jest.Mock).mockResolvedValueOnce([]);
    (getInspections as jest.Mock).mockResolvedValueOnce([]);
    (confirmMandateHeartbeat as jest.Mock).mockResolvedValueOnce({ status: 'Healthy' });

    const { findByText } = render(
      <InventoryRentalTab inventoryId="inv-1" inventory={{ deals: [] }} onRefresh={jest.fn()} />
    );

    fireEvent.press(await findByText('✓ Confirm 72h Heartbeat'));
    await waitFor(() =>
      expect(confirmMandateHeartbeat).toHaveBeenCalledWith(
        'mandate-77',
        expect.objectContaining({ mandateId: 'mandate-77', confirmedByOwner: true })
      )
    );
  });

  it('BookingTenancyWorkspace renders 7-tab Tenancy controls inside Core Booking Detail', async () => {
    (getRentObligations as jest.Mock).mockResolvedValueOnce([{ _id: 'ob-1', periodKey: '2026-06', dueAmount: 40000, paidAmount: 0, status: 'Due' }]);
    (getRentalTenancyLedger as jest.Mock).mockResolvedValueOnce({ isBalanced: true, totalDebit: 40000, totalCredit: 40000, entries: [] });
    (getKycCases as jest.Mock).mockResolvedValueOnce([]);
    (getRentalPoliceVerifications as jest.Mock).mockResolvedValueOnce([]);
    (getRentalAgreements as jest.Mock).mockResolvedValueOnce([]);
    (getHandovers as jest.Mock).mockResolvedValueOnce([]);
    (getExitSettlements as jest.Mock).mockResolvedValueOnce([]);
    (getMaintenanceRequests as jest.Mock).mockResolvedValueOnce([]);
    (getRentalOwnerStatements as jest.Mock).mockResolvedValueOnce([]);
    (getRentalSettlements as jest.Mock).mockResolvedValueOnce([]);
    (recordManualRentalPayment as jest.Mock).mockResolvedValueOnce({ success: true });

    const { findByText, getByText } = render(
      <BookingTenancyWorkspace tenancyId="ten-99" booking={{ rentalBookingMeta: { tenancyNumber: 'TEN-99' } }} />
    );

    expect(await findByText(/7-Tab Tenancy Lifecycle Workspace/)).toBeTruthy();
    fireEvent.press(getByText('Record Pay'));
    await waitFor(() => expect(recordManualRentalPayment).toHaveBeenCalledWith(expect.objectContaining({ tenancyId: 'ten-99', obligationId: 'ob-1' })));
  });

  it('AccountsRentalViews renders Rent Collections cleanly inside Core Accounts Tab', async () => {
    (getRentObligations as jest.Mock).mockResolvedValueOnce([
      { _id: 'ob-2', periodKey: '2026-06', dueAmount: 25000, paidAmount: 0, status: 'Overdue', tenancyId: { _id: 't2', tenancyNumber: 'TEN-02' } },
    ]);

    const { findByText } = render(<AccountsRentalViews mode="collections" />);
    expect(await findByText('Monthly Rent Collections (1)')).toBeTruthy();
    expect(await findByText(/TEN-02/)).toBeTruthy();
  });
});

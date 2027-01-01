import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import CompanyDetailScreen from '../company-detail';
import api from '@/services/api';
import { getActivities } from '@/services/activities.service';
import { clearDetailCacheForTests } from '@/utils/detailCache';

let mockCompanyId = 'comp-100';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: mockCompanyId }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => {
      cb();
    }, [cb]);
  },
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#F8FAFC',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      primary: '#2563EB',
      success: '#10B981',
      danger: '#EF4444',
    },
  }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

const DESIG_ID = '64d100000000000000000001';

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    lookups: [],
    getLookupValue: (_type: string, val: any) => {
      const map: Record<string, string> = {
        [DESIG_ID]: 'Senior Sales Director',
      };
      const idStr = typeof val === 'object' && val !== null ? String(val._id || '') : String(val ?? '');
      if (map[idStr]) return map[idStr];
      if (/^[a-f0-9]{24}$/i.test(idStr)) return '—';
      return idStr || '—';
    },
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

jest.mock('@/services/activities.service', () => ({
  getActivities: jest.fn(),
}));

describe('CompanyDetailScreen Account-360 SaaS Parity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearDetailCacheForTests();
    mockCompanyId = 'comp-100';
  });

  it('preserves legacy multi-endpoint fallback hydration and inventory display rules', async () => {
    const sampleCompany = {
      _id: 'comp-100',
      name: 'Apex Builders Pvt Ltd',
      companyType: 'Developer',
      industry: 'Real Estate',
      companySubCategory: 'Residential Luxury',
      phones: [{ phoneNumber: '9811223344' }],
      emails: [{ address: 'info@apexbuilders.in' }],
      panNumber: 'ABCDE1234F',
      gstNumber: '07ABCDE1234F1Z5',
      cinNumber: 'U45201DL2020PTC123456',
      website: 'https://apexbuilders.in',
      owner: { fullName: 'Sneha Koli' },
      teams: [{ name: 'Enterprise Desk' }],
      source: 'Direct',
      isPreferredPartner: true,
      authorizedSignatory: {
        name: 'Vikram Sethi',
        mobile: '9811223399',
        email: 'vikram@apexbuilders.in',
      },
      addresses: {
        registeredOffice: {
          hNo: 'Plot 18',
          street: 'Sector 18',
          city: 'Gurugram',
          state: 'Haryana',
          pincode: '122015',
        },
      },
      employees: [
        { _id: 'emp-1', fullName: 'Vikram Sethi', designation: DESIG_ID },
      ],
    };

    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/companies/comp-100') return Promise.resolve({ data: { success: true, data: sampleCompany } });
      if (url === '/projects') return Promise.resolve({ data: { data: [{ _id: 'p-1', name: 'Apex Heights', category: 'High Rise' }] } });
      if (url === '/companies/comp-100/associated-assets') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              properties: [
                {
                  _id: 'i-assoc-1',
                  unitNo: 'B-202',
                  status: 'Available',
                  projectName: 'Apex Heights',
                  price: 18500000,
                  associates: [{ contact: 'emp-1', relationship: 'Partner' }],
                },
              ],
              deals: [],
            },
          },
        });
      }
      if (url === '/deals') return Promise.resolve({ data: { records: [{ _id: 'd-100001', stage: 'Closed', price: 25000000, projectName: { name: 'Apex Heights' } }] } });
      if (url === '/inventory') {
        return Promise.resolve({
          data: {
            records: [
              {
                _id: 'i-1',
                unitNo: 'T1-901',
                status: 'Available',
                projectName: 'Apex Heights',
                price: 25000000,
                owners: ['emp-1'],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    (getActivities as jest.Mock).mockResolvedValue({
      data: [
        {
          _id: 'c-act-1',
          type: 'Task',
          subject: 'Sign Channel Partner MOU',
          description: 'Review final commercial terms',
          status: 'Pending',
          createdAt: '2026-03-21T10:00:00.000Z',
        },
      ],
    });

    const { getAllByText, getByText, getByLabelText, queryByText } = render(<CompanyDetailScreen />);

    await waitFor(() => expect(getByText('Apex Builders Pvt Ltd')).toBeTruthy(), { timeout: 4000 });

    expect(getByText('Company Details')).toBeTruthy();
    expect(getByText('GST: 07ABCDE1234F1Z5')).toBeTruthy();
    expect(getByText('Developer')).toBeTruthy();
    expect(getByText(/Real Estate · Preferred Partner/)).toBeTruthy();

    ['Activities', 'Overview', 'Commercial', 'Address', 'Employees', 'Deals', 'Leads', 'Bookings', 'Inventory', 'Projects'].forEach((tab) =>
      expect(getAllByText(tab).length).toBeGreaterThanOrEqual(1)
    );

    await waitFor(() => expect(getByText('Enterprise Desk')).toBeTruthy(), { timeout: 4000 });
    expect(getByText('Sneha Koli')).toBeTruthy();
    expect(getAllByText('Apex Heights').length).toBeGreaterThanOrEqual(3);
    expect(getByText('Senior Sales Director')).toBeTruthy();
    expect(queryByText(DESIG_ID)).toBeNull();
    expect(getByText('Owned Inventory')).toBeTruthy();
    expect(getByText('Associated Inventory')).toBeTruthy();
    expect(getByText('Unit T1-901')).toBeTruthy();
    expect(getByText('Unit B-202')).toBeTruthy();
    expect(queryByText('₹1.85Cr')).toBeNull();
    expect(getByText(/Sign Channel Partner MOU/)).toBeTruthy();

    fireEvent.press(getByLabelText('Filter activities'));
    expect(getByText('Tasks')).toBeTruthy();
    expect(getByText('Notes')).toBeTruthy();
  });

  it('hydrates in one call from /companies/:id/workspace with KYC vault, multi-offices, commercial terms, leads & bookings', async () => {
    mockCompanyId = 'comp-ws-1';
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/companies/comp-ws-1/workspace') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              company: {
                _id: 'comp-ws-1',
                name: 'Sovereign Realty Partners',
                relationshipType: 'Channel Partner',
                industry: 'Real Estate',
                gstNumber: '06AAAAA1111A1Z5',
                reraNumber: 'HRERA-PKL-991',
                partnerScore: 88,
                isPreferredPartner: true,
                isVerifiedBroker: true,
                addresses: {
                  registeredOffice: { street: 'MG Road', city: 'Gurugram', state: 'Haryana' },
                  corporateOffice: { street: 'Golf Course Road', city: 'Gurugram', state: 'Haryana' },
                  siteOffice: [{ siteName: 'Wing B Pavilion', street: 'Sector 65', city: 'Gurugram' }],
                },
                employees: [],
                groups: [{ _id: 'g1', name: 'North India Elite' }],
              },
              stats: { projects: 2, inventory: 4, deals: 3, revenue: 12000000, leads: 5, bookings: 2 },
              commercial: {
                partnerScore: 88,
                commissionAgreementStatus: 'Active',
                creditLimit: 5000000,
                outstandingAmount: 500000,
                creditUtilizationPct: 10,
                agreementAlert: { status: 'expiringSoon', daysRemaining: 6, endDate: '2027-01-07T00:00:00.000Z' },
                agreementDetails: {
                  agreementNumber: 'MOU-2026-88',
                  paymentTerms: 'Net 15 Days',
                  commissionSlabs: [{ label: 'Tier 1 Luxury', ratePercent: 2.5 }],
                },
              },
              documents: [
                { _id: 'doc-1', name: 'Signed Channel Partner MOU', type: 'MOU', documentNumber: 'MOU-2026-88', url: 'https://cdn.example.com/mou.pdf' },
              ],
              projects: [{ _id: 'p-ws-1', name: 'Sovereign Greens', category: 'Plots' }],
              inventory: { owned: [], associated: [] },
              deals: [],
              leads: [{ _id: 'l-1', firstName: 'Asha', lastName: 'Verma', mobile: '9876543210', stage: 'Qualified' }],
              bookings: [{ _id: 'b-1', bookingNumber: 'BK-2026-09', status: 'Confirmed', projectName: 'Sovereign Greens', unitNo: 'G-12', totalDealValue: 7500000 }],
              activities: [{ _id: 'a-1', type: 'Call', subject: 'Quarterly Review', status: 'Completed', createdAt: '2026-12-20T09:00:00.000Z' }],
              rentalSummary: { contactCount: 1, mandates: [], tenancies: [], statements: [] },
              meta: { permissions: { canEdit: true } },
            },
          },
        });
      }
      throw new Error(`Unexpected legacy API call: ${url}`);
    });

    const { getByText, getByLabelText } = render(<CompanyDetailScreen />);

    await waitFor(() => expect(getByText('Sovereign Realty Partners')).toBeTruthy(), { timeout: 4000 });
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith('/companies/comp-ws-1/workspace');

    expect(await waitFor(() => getByText(/Commission agreement expires in 6 day\(s\)\./), { timeout: 4000 })).toBeTruthy();
    expect(getByText('HRERA-PKL-991')).toBeTruthy();
    expect(getByText('North India Elite')).toBeTruthy();
    expect(getByText('MOU-2026-88')).toBeTruthy();
    expect(getByText('Tier 1 Luxury')).toBeTruthy();
    expect(getByText('2.5%')).toBeTruthy();
    expect(getByText(/10%/)).toBeTruthy();
    expect(getByText('Signed Channel Partner MOU')).toBeTruthy();
    expect(getByLabelText('Upload KYC document')).toBeTruthy();
    expect(getByText('Corporate Office')).toBeTruthy();
    expect(getByText('Site Office · Wing B Pavilion')).toBeTruthy();
    expect(getByText('Asha Verma')).toBeTruthy();
    expect(getByText('BK-2026-09')).toBeTruthy();
  });

  it('fails closed with Access Denied (403) when workspace endpoint returns 403', async () => {
    mockCompanyId = 'comp-denied';
    (api.get as jest.Mock).mockRejectedValue({
      response: { status: 403, data: { error: 'Forbidden' } },
    });

    const { getByText } = render(<CompanyDetailScreen />);
    await waitFor(() => expect(getByText('Access Denied (403)')).toBeTruthy(), { timeout: 4000 });
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).not.toHaveBeenCalledWith('/companies/comp-denied');
  });

  it('renders Company not found state on 404 without falling back', async () => {
    mockCompanyId = 'comp-missing';
    (api.get as jest.Mock).mockRejectedValue({
      response: { status: 404, data: { error: 'Company not found' } },
    });

    const { getByText } = render(<CompanyDetailScreen />);
    await waitFor(() => expect(getByText('Company not found')).toBeTruthy(), { timeout: 4000 });
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('hides edit and document vault mutation controls when workspace meta.permissions.canEdit is false', async () => {
    mockCompanyId = 'comp-readonly';
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/companies/comp-readonly/workspace') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              company: { _id: 'comp-readonly', name: 'ReadOnly Corp', employees: [] },
              stats: { projects: 0, inventory: 0, deals: 0, revenue: 0, leads: 0, bookings: 0 },
              commercial: { commissionAgreementStatus: 'Active', partnerScore: 70 },
              documents: [{ _id: 'doc-ro', name: 'ReadOnly MOU', type: 'MOU', url: 'https://cdn.example.com/ro.pdf' }],
              projects: [],
              inventory: { owned: [], associated: [] },
              deals: [],
              leads: [],
              bookings: [],
              activities: [],
              rentalSummary: null,
              meta: { permissions: { canEdit: false } },
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const { getByText, queryByLabelText, queryByText } = render(<CompanyDetailScreen />);
    await waitFor(() => expect(getByText('ReadOnly Corp')).toBeTruthy(), { timeout: 4000 });

    await waitFor(() => expect(getByText('ReadOnly MOU')).toBeTruthy(), { timeout: 4000 });
    expect(queryByLabelText('Upload KYC document')).toBeNull();
    expect(queryByLabelText('Delete ReadOnly MOU')).toBeNull();
    expect(queryByText('Edit Terms')).toBeNull();
    expect(queryByText('+ Add Employee')).toBeNull();
  });

  it('hydrates live canonical Backend /workspace response shape (totalProjects, closedRevenue, flat inventory, top-level agreementAlert & creditUtilization)', async () => {
    mockCompanyId = 'comp-live-backend';
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/companies/comp-live-backend/workspace') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              company: {
                _id: 'comp-live-backend',
                name: 'Live Backend Builders',
                relationshipType: 'Developer',
                partnerScore: 91,
                commissionAgreementStatus: 'Active',
                agreementDetails: {
                  agreementType: 'Sole Selling',
                  standardCommission: '3% + GST',
                  validUntil: '2027-01-10T00:00:00.000Z',
                },
                incentiveSlabs: [{ slabName: 'Platinum', minRevenue: 10000000, maxRevenue: 50000000, kicker: 1.5 }],
                documents: [
                  { _id: 'd-live-1', name: 'RERA Cert', type: 'RERA', documentNumber: 'HRERA-99', url: 'https://cdn.example.com/rera.pdf' },
                ],
                employees: [],
              },
              permissions: { projects: true, deals: true, inventory: true, contacts: true, activities: true, leads: true, bookings: true },
              stats: {
                totalProjects: 4,
                totalInventory: 2,
                totalDeals: 6,
                closedRevenue: 24000000,
                totalLeads: 9,
                totalBookings: 3,
              },
              agreementAlert: {
                validUntil: '2027-01-10T00:00:00.000Z',
                daysRemaining: 9,
                isExpired: false,
                expiresSoon: true,
              },
              creditUtilization: {
                creditLimit: 10000000,
                outstandingAmount: 2500000,
                utilizationPercent: 25,
              },
              projects: [{ _id: 'p-live-1', name: 'Live Tower', category: 'High Rise' }],
              inventory: [
                { _id: 'i-live-owned', unitNo: 'A-101', status: 'Available', projectName: 'Live Tower', _companyRelation: 'Owner' },
                { _id: 'i-live-proj', unitNo: 'B-502', status: 'Available', projectName: 'Live Tower', _companyRelation: 'Project' },
              ],
              deals: [
                {
                  _id: 'deal-emp-1',
                  dealId: 'SELL-901',
                  unitNo: 'A-101',
                  projectId: { name: 'Live Tower' },
                  owner: { fullName: 'Vikram Mehta' },
                  stage: 'Negotiation',
                  quotePrice: 12500000,
                },
                {
                  _id: 'deal-emp-2',
                  dealId: 'SELL-902',
                  projectId: { name: 'Live Tower' },
                  inventoryId: { _id: 'inv-ref-902', unitNo: '704', block: 'C Block' },
                  owner: { fullName: 'Vikram Mehta' },
                  stage: 'Open',
                  quotePrice: 9800000,
                },
              ],
              leads: [{ _id: 'l-live-1', firstName: 'Rohan', lastName: 'Sharma', mobile: '9800011223', requirement: 'Plot' }],
              bookings: [{ _id: 'bk-live-1', applicationNo: 'APP-771', status: 'Active', project: { name: 'Live Tower' }, unitNumber: 'A-101', totalDealAmount: 9500000 }],
              activities: [],
            },
          },
        });
      }
      if (url === '/rental/companies/comp-live-backend/summary') {
        return Promise.resolve({ data: { success: true, data: { contactCount: 2, mandates: [], tenancies: [], statements: [] } } });
      }
      return Promise.resolve({ data: {} });
    });

    const { getByText, findByText } = render(<CompanyDetailScreen />);
    await waitFor(() => expect(getByText('Live Backend Builders')).toBeTruthy(), { timeout: 4000 });

    expect(getByText(/Commission agreement expires in 9 day\(s\)\./)).toBeTruthy();
    expect(getByText('₹2.40Cr')).toBeTruthy();
    expect(getByText('Sole Selling')).toBeTruthy();
    expect(getByText('3% + GST')).toBeTruthy();
    expect(getByText('Platinum')).toBeTruthy();
    expect(getByText('+1.5%')).toBeTruthy();
    expect(getByText(/25%/)).toBeTruthy();
    expect(getByText('Unit A-101')).toBeTruthy();
    expect(getByText('Unit B-502')).toBeTruthy();
    expect(getByText('Rohan Sharma')).toBeTruthy();
    expect(getByText('APP-771')).toBeTruthy();
    expect(getByText('SELL-901')).toBeTruthy();
    expect(getByText('SELL-902')).toBeTruthy();
    expect(getByText(/C Block • Unit 704/)).toBeTruthy();
    expect(getByText('₹1.25Cr')).toBeTruthy();
    expect(await findByText(/Corporate Rental Portfolio \(2 Linked Contacts\)/)).toBeTruthy();
  });
});

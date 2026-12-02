import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const ROOT = path.resolve(import.meta.dirname, '..');

function loadTsModule(relPath, customMocks = {}) {
    const filePath = path.join(ROOT, relPath);
    const source = fs.readFileSync(filePath, 'utf8');
    const compiled = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            esModuleInterop: true,
        },
        fileName: filePath,
    }).outputText;

    const mod = { exports: {} };
    const sandboxRequire = (id) => {
        if (Object.prototype.hasOwnProperty.call(customMocks, id)) {
            return customMocks[id];
        }
        return require(id);
    };
    const fn = new vm.Script(
        `(function(exports, require, module, __filename, __dirname) { ${compiled}\n})`
    ).runInThisContext();
    fn(mod.exports, sandboxRequire, mod, filePath, path.dirname(filePath));
    return mod.exports;
}

const rbac = loadTsModule('services/rbac.ts');

test('Admin user receives unrestricted access across all Classic modules and Rental Field capabilities', () => {
    const adminCaps = rbac.resolveEffectiveCapabilities({
        email: 'admin@bharatproperties.local',
        isAdmin: true,
        role: { name: 'Admin', isSystemRole: true, moduleAccess: {} },
    });

    assert.equal(adminCaps.isAdmin, true);
    assert.equal(rbac.canUseClassicMode(adminCaps), true);
    assert.equal(rbac.canUseFieldMode(adminCaps), true);
    assert.equal(rbac.hasModuleAccess(adminCaps, 'leads'), true);
    assert.equal(rbac.hasModuleAccess(adminCaps, 'rentals'), true);
    assert.equal(rbac.hasRentalFieldAccess(adminCaps, 'inspections'), true);
    assert.equal(rbac.hasRentalFieldAccess(adminCaps, 'mandatesConsent'), true);
    assert.equal(rbac.hasRentalFieldAccess(adminCaps, 'visitTours'), true);
    assert.equal(rbac.hasRentalFieldAccess(adminCaps, 'handovers'), true);
    assert.equal(rbac.hasRentalFieldAccess(adminCaps, 'incentives'), true);
    assert.equal(rbac.hasRentalFieldAccess(adminCaps, 'contactReveal'), true);
});

test('Restricted Inspector role sees ONLY permitted Rental Field actions and hides unpermitted CRM tabs', () => {
    const inspectorCaps = rbac.resolveEffectiveCapabilities({
        email: 'inspector@bharatproperties.local',
        isAdmin: false,
        mobileCapabilities: {
            isAdmin: false,
            modules: {
                leads: false,
                deals: false,
                contacts: false,
                companies: false,
                inventory: true,
                projects: false,
                activities: true,
                bookings: false,
                marketing: false,
                reports: false,
                matching: false,
                rentals: true,
            },
            rentalField: {
                view: true,
                inspections: true,
                mandatesConsent: false,
                visitTours: false,
                handovers: false,
                incentives: true,
                contactReveal: false,
            },
        },
    });

    assert.equal(rbac.hasRentalFieldAccess(inspectorCaps, 'view'), true);
    assert.equal(rbac.hasRentalFieldAccess(inspectorCaps, 'inspections'), true);
    assert.equal(rbac.hasRentalFieldAccess(inspectorCaps, 'incentives'), true);
    assert.equal(rbac.hasRentalFieldAccess(inspectorCaps, 'mandatesConsent'), false);
    assert.equal(rbac.hasRentalFieldAccess(inspectorCaps, 'visitTours'), false);
    assert.equal(rbac.hasRentalFieldAccess(inspectorCaps, 'handovers'), false);
    assert.equal(rbac.hasRentalFieldAccess(inspectorCaps, 'contactReveal'), false);

    // Hybrid 'both' mode shows only inventory, activities, index, and rental-field
    assert.equal(rbac.isTabAllowed('index', inspectorCaps, 'both'), true);
    assert.equal(rbac.isTabAllowed('rental-field', inspectorCaps, 'both'), true);
    assert.equal(rbac.isTabAllowed('inventory', inspectorCaps, 'both'), true);
    assert.equal(rbac.isTabAllowed('activities', inspectorCaps, 'both'), true);
    assert.equal(rbac.isTabAllowed('leads', inspectorCaps, 'both'), false);
    assert.equal(rbac.isTabAllowed('deals', inspectorCaps, 'both'), false);
    assert.equal(rbac.isTabAllowed('bookings', inspectorCaps, 'both'), false);
    assert.equal(rbac.isTabAllowed('marketing', inspectorCaps, 'both'), false);
});

test('Workspace Mode switcher hides Rental tab in Classic mode and hides Classic tabs in Field mode', () => {
    const hybridCaps = rbac.resolveEffectiveCapabilities({ isAdmin: true });

    // Classic mode hides rental-field tab, allows classic tabs
    assert.equal(rbac.isTabAllowed('index', hybridCaps, 'classic'), true);
    assert.equal(rbac.isTabAllowed('rental-field', hybridCaps, 'classic'), false);
    assert.equal(rbac.isTabAllowed('leads', hybridCaps, 'classic'), true);
    assert.equal(rbac.isTabAllowed('deals', hybridCaps, 'classic'), true);

    // Field mode hides classic tabs, keeps index + rental-field
    assert.equal(rbac.isTabAllowed('index', hybridCaps, 'field'), true);
    assert.equal(rbac.isTabAllowed('rental-field', hybridCaps, 'field'), true);
    assert.equal(rbac.isTabAllowed('leads', hybridCaps, 'field'), false);
    assert.equal(rbac.isTabAllowed('deals', hybridCaps, 'field'), false);
    assert.equal(rbac.isTabAllowed('inventory', hybridCaps, 'field'), false);
});

test('resolveEffectiveAppMode enforces role capabilities when switching modes', () => {
    const classicOnlyCaps = rbac.resolveEffectiveCapabilities({
        mobileCapabilities: {
            isAdmin: false,
            modules: {
                leads: true, deals: false, contacts: false, companies: false,
                inventory: false, projects: false, activities: false, bookings: false,
                marketing: false, reports: false, matching: false, rentals: false,
            },
            rentalField: {
                view: false, inspections: false, mandatesConsent: false,
                visitTours: false, handovers: false, incentives: false, contactReveal: false,
            },
        },
    });
    assert.equal(rbac.resolveEffectiveAppMode('field', classicOnlyCaps), 'classic');

    const fieldOnlyCaps = rbac.resolveEffectiveCapabilities({
        mobileCapabilities: {
            isAdmin: false,
            modules: {
                leads: false, deals: false, contacts: false, companies: false,
                inventory: false, projects: false, activities: false, bookings: false,
                marketing: false, reports: false, matching: false, rentals: true,
            },
            rentalField: {
                view: true, inspections: true, mandatesConsent: false,
                visitTours: false, handovers: false, incentives: false, contactReveal: false,
            },
        },
    });
    assert.equal(rbac.resolveEffectiveAppMode('classic', fieldOnlyCaps), 'field');
});

test('Offline outbox enqueues with idempotencyKey, syncs 200 items, and quarantines 409 conflicts', async () => {
    const store = new Map();
    const outbox = loadTsModule('services/offlineOutbox.service.ts', {
        '@react-native-async-storage/async-storage': {
            __esModule: true,
            default: {
                getItem: async (k) => (store.has(k) ? store.get(k) : null),
                setItem: async (k, v) => { store.set(k, v); },
            },
        },
        '@react-native-community/netinfo': {
            __esModule: true,
            default: { addEventListener: () => () => {} },
        },
    });

    await outbox.enqueueOfflineAction({
        actionType: 'COMPLETE_INSPECTION',
        endpoint: '/rental/inspections/insp1/complete',
        method: 'POST',
        payload: { overallRating: 4 },
        entityLabel: 'Insp 1',
    });

    await outbox.enqueueOfflineAction({
        actionType: 'MOVE_IN_HANDOVER',
        endpoint: '/rental/handovers/move-in',
        method: 'POST',
        payload: { tenancyId: 'ten1' },
        entityLabel: 'Locked Handover',
    });

    const queued = await outbox.getOutboxItems();
    assert.equal(queued.length, 2);
    assert.ok(queued[0].idempotencyKey.startsWith('mob_'));

    const flushResult = await outbox.flushOfflineOutbox({
        request: async ({ url, data }) => {
            assert.ok(data.idempotencyKey);
            if (url.includes('handovers/move-in')) {
                const err = new Error('HANDOVER_LOCKED');
                err.response = { status: 409, data: { message: 'HANDOVER_LOCKED: Already approved' } };
                throw err;
            }
            return { status: 200, data: { success: true } };
        },
    });

    assert.equal(flushResult.synced, 1);
    assert.equal(flushResult.conflicts, 1);
    assert.equal(flushResult.remaining, 1);

    const remaining = await outbox.getOutboxItems();
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].status, 'conflict');

    await outbox.clearConflictOutboxItems();
    assert.equal((await outbox.getOutboxItems()).length, 0);
});

test('Offline-to-online sync keeps idempotencyKey across failed network attempts and enforces field screen RBAC', async () => {
    const store = new Map();
    const outbox = loadTsModule('services/offlineOutbox.service.ts', {
        '@react-native-async-storage/async-storage': {
            __esModule: true,
            default: {
                getItem: async (k) => (store.has(k) ? store.get(k) : null),
                setItem: async (k, v) => { store.set(k, v); },
            },
        },
        '@react-native-community/netinfo': {
            __esModule: true,
            default: { addEventListener: () => () => {} },
        },
    });

    const enqueued = await outbox.enqueueOfflineAction({
        actionType: 'UPDATE_VISIT_STOP',
        endpoint: '/rental/visit-batches/vb1/visits/v1',
        method: 'PUT',
        payload: { status: 'Visited', rating: 5 },
        entityLabel: 'Stop 1',
    });

    const firstFlush = await outbox.flushOfflineOutbox({
        request: async () => {
            const netErr = new Error('Network Error');
            netErr.code = 'ERR_NETWORK';
            throw netErr;
        },
    });
    assert.equal(firstFlush.synced, 0);
    assert.equal(firstFlush.failed, 0);
    assert.equal(firstFlush.remaining, 1);
    const queuedAfterFail = await outbox.getOutboxItems();
    assert.equal(queuedAfterFail.length, 1);
    assert.equal(queuedAfterFail[0].status, 'pending');
    assert.equal(queuedAfterFail[0].idempotencyKey, enqueued.idempotencyKey);
    assert.equal(queuedAfterFail[0].retryCount, 1);

    const seenKeys = [];
    const secondFlush = await outbox.flushOfflineOutbox({
        request: async ({ data }) => {
            seenKeys.push(data.idempotencyKey);
            return { status: 200, data: { success: true } };
        },
    });
    assert.equal(secondFlush.synced, 1);
    assert.equal(secondFlush.remaining, 0);
    assert.deepEqual(seenKeys, [enqueued.idempotencyKey]);

    const leasingExec = rbac.resolveEffectiveCapabilities({
        email: 'exec@bharatproperties.local',
        isAdmin: false,
        mobileCapabilities: {
            isAdmin: false,
            modules: { leads: true, deals: true, rentals: true, inventory: true, activities: true },
            rentalField: {
                view: true,
                inspections: false,
                mandatesConsent: true,
                visitTours: true,
                handovers: true,
                incentives: true,
                contactReveal: false,
            },
        },
    });
    assert.equal(rbac.hasRentalFieldAccess(leasingExec, 'visitTours'), true);
    assert.equal(rbac.hasRentalFieldAccess(leasingExec, 'mandatesConsent'), true);
    assert.equal(rbac.hasRentalFieldAccess(leasingExec, 'inspections'), false);
    assert.equal(rbac.hasRentalFieldAccess(leasingExec, 'contactReveal'), false);

    // Offline failInspection & recordMoveOutInspection retain identical upfront idempotencyKey into outbox
    let observedHttpKey = null;
    const fieldSvc = loadTsModule('services/rentalField.service.ts', {
        'react-native': { Platform: { OS: 'android' } },
        './api': {
            __esModule: true,
            default: {
                post: async (_url, body) => {
                    observedHttpKey = body?.idempotencyKey;
                    const netErr = new Error('Network Error');
                    netErr.code = 'ERR_NETWORK';
                    throw netErr;
                },
                put: async (_url, body) => {
                    observedHttpKey = body?.idempotencyKey;
                    const netErr = new Error('Network Error');
                    netErr.code = 'ERR_NETWORK';
                    throw netErr;
                },
            },
        },
        './offlineOutbox.service': outbox,
    });

    const failRes = await fieldSvc.failInspection('insp99', { failureReason: 'Locked door' });
    assert.equal(failRes.queuedOffline, true);
    assert.ok(observedHttpKey && failRes.outboxItem.idempotencyKey === observedHttpKey);

    observedHttpKey = null;
    const moveOutRes = await fieldSvc.recordMoveOutInspection('hnd99', { roomChecklist: [] });
    assert.equal(moveOutRes.queuedOffline, true);
    assert.ok(observedHttpKey && moveOutRes.outboxItem.idempotencyKey === observedHttpKey);
});

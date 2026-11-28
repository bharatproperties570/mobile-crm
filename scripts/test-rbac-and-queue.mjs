import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

function loadTsModule(relPath) {
    const full = path.resolve(process.cwd(), relPath);
    const src = fs.readFileSync(full, 'utf8');
    const js = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const mod = { exports: {} };
    const fn = new Function('exports', 'require', 'module', js);
    fn(mod.exports, (id) => {
        if (id === '@react-native-async-storage/async-storage') {
            const mem = new Map();
            return {
                __esModule: true,
                default: {
                    getItem: async (k) => (mem.has(k) ? mem.get(k) : null),
                    setItem: async (k, v) => { mem.set(k, v); },
                    removeItem: async (k) => { mem.delete(k); },
                },
            };
        }
        throw new Error(`Unexpected require ${id}`);
    }, mod);
    return mod.exports;
}

test('Mobile User-Management RBAC grants Admin full access and restricts non-admin functions strictly', () => {
    const { isAdminUser, resolveUserCapabilities } = loadTsModule('utils/rbac.ts');

    const adminCaps = resolveUserCapabilities({
        email: 'bharatproperties570@gmail.com',
        role: { name: 'Administrator' },
    });
    assert.equal(isAdminUser({ email: 'bharatproperties570@gmail.com' }), true);
    assert.equal(adminCaps.isAdmin, true);
    assert.equal(adminCaps.modules.rentals, true);
    assert.equal(adminCaps.rentalField.contactReveal, true);
    assert.equal(adminCaps.rentalField.visitTours, true);

    const restrictedExecCaps = resolveUserCapabilities({
        email: 'exec@bharatproperties.co',
        dataScope: 'assigned',
        role: {
            name: 'Listing Executive',
            moduleAccess: {
                inventory: { view: true },
                deals: { view: true },
                leads: { view: false },
                rentals: { view: true, create: true, edit: false },
                rentalField: {
                    configured: true,
                    view: true,
                    inspections: true,
                    mandatesConsent: true,
                    visitTours: false,
                    handovers: false,
                    incentives: true,
                    contactReveal: false,
                },
            },
        },
    });
    assert.equal(restrictedExecCaps.isAdmin, false);
    assert.equal(restrictedExecCaps.modules.inventory, true);
    assert.equal(restrictedExecCaps.modules.leads, false);
    assert.equal(restrictedExecCaps.rentalField.inspections, true);
    assert.equal(restrictedExecCaps.rentalField.visitTours, false);
    assert.equal(restrictedExecCaps.rentalField.contactReveal, false);
});

test('Offline Field Queue replays with idempotencyKey and isolates 409 conflicts safely', async () => {
    const q = loadTsModule('utils/offlineFieldQueue.ts');
    await q.enqueueFieldAction({
        idempotencyKey: 'KEY-1',
        type: 'COMPLETE_INSPECTION',
        title: 'Flat 101',
        method: 'POST',
        endpoint: '/rental/inspections/1/complete',
        payload: { overallRating: 5 },
    });
    await q.enqueueFieldAction({
        idempotencyKey: 'KEY-2',
        type: 'MOVE_IN_HANDOVER',
        title: 'Flat 202',
        method: 'POST',
        endpoint: '/rental/handovers/move-in',
        payload: { tenancyId: '2' },
    });

    const flush1 = await q.flushOutboxQueue(async (_m, _e, body) => {
        if (body.idempotencyKey === 'KEY-2') {
            const err = new Error('INSPECTION_LOCKED_CONFLICT');
            err.status = 409;
            throw err;
        }
        return { ok: true };
    });

    assert.equal(flush1.syncedCount, 1);
    assert.equal(flush1.conflictCount, 1);
    assert.equal(flush1.remainingCount, 1);
    const rem = await q.getOutboxItems();
    assert.equal(rem[0].idempotencyKey, 'KEY-2');
    assert.equal(rem[0].status, 'conflict');
});

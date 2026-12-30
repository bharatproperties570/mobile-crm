const fs = require('fs');
const os = require('os');
const path = require('path');
const { compileModsAsync } = require('@expo/config-plugins');
const withCallerOverlay = require('../withCallerOverlay');

describe('withCallerOverlay Expo Config Plugin (Phase 4)', () => {
    let tmpRoot;

    beforeEach(() => {
        tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-caller-overlay-'));
        const mainDir = path.join(tmpRoot, 'android/app/src/main');
        const pkgDir = path.join(mainDir, 'java/com/bharatproperties/crm');
        fs.mkdirSync(pkgDir, { recursive: true });

        fs.writeFileSync(
            path.join(mainDir, 'AndroidManifest.xml'),
            `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:name=".MainApplication" />
</manifest>
`,
            'utf8'
        );

        fs.writeFileSync(
            path.join(pkgDir, 'MainApplication.kt'),
            `package com.bharatproperties.crm

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactPackage

class MainApplication : Application(), ReactApplication {
  override fun getPackages(): List<ReactPackage> =
    PackageList(this).packages.apply {
      // Packages can be added manually here
    }
}
`,
            'utf8'
        );
    });

    afterEach(() => {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    });

    it('generates Kotlin overlay module, BroadcastReceiver, manifest entries, and MainApplication registration idempotently', async () => {
        const baseConfig = {
            name: 'Bharat Properties CRM',
            slug: 'bharat-properties-crm-mobile',
            android: { package: 'com.bharatproperties.crm' },
        };

        let modded = withCallerOverlay({ ...baseConfig });
        modded = await compileModsAsync(modded, {
            projectRoot: tmpRoot,
            platforms: ['android'],
        });

        // Re-run to verify idempotency
        let moddedTwice = withCallerOverlay({ ...baseConfig });
        await compileModsAsync(moddedTwice, {
            projectRoot: tmpRoot,
            platforms: ['android'],
        });

        const overlayDir = path.join(tmpRoot, 'android/app/src/main/java/com/bharatproperties/crm/calleroverlay');
        expect(fs.existsSync(path.join(overlayDir, 'CallerOverlayPackage.kt'))).toBe(true);
        expect(fs.existsSync(path.join(overlayDir, 'CallerOverlayModule.kt'))).toBe(true);
        expect(fs.existsSync(path.join(overlayDir, 'CallerOverlayWindow.kt'))).toBe(true);
        expect(fs.existsSync(path.join(overlayDir, 'IncomingCallReceiver.kt'))).toBe(true);

        const receiverSrc = fs.readFileSync(path.join(overlayDir, 'IncomingCallReceiver.kt'), 'utf8');
        expect(receiverSrc).toContain('/calls/caller-id?phone=');
        expect(receiverSrc).toContain('/activities/mobile-sync');
        expect(receiverSrc).toContain('CallLog.Calls.CONTENT_URI');
        expect(receiverSrc).toContain('EXTRA_STATE_RINGING');
        expect(receiverSrc).toContain('EXTRA_STATE_IDLE');

        const manifestSrc = fs.readFileSync(path.join(tmpRoot, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
        expect(manifestSrc).toContain('android.permission.SYSTEM_ALERT_WINDOW');
        expect(manifestSrc).toContain('android.permission.READ_PHONE_STATE');
        expect(manifestSrc).toContain('android.intent.action.PHONE_STATE');
        expect(manifestSrc.match(/IncomingCallReceiver/g)).toHaveLength(1);

        const mainAppSrc = fs.readFileSync(
            path.join(tmpRoot, 'android/app/src/main/java/com/bharatproperties/crm/MainApplication.kt'),
            'utf8'
        );
        expect(mainAppSrc.match(/add\(CallerOverlayPackage\(\)\)/g)).toHaveLength(1);
    });
});

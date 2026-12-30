const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const RECEIVER_NAME = '.calleroverlay.IncomingCallReceiver';

function getCallerOverlayPackageKt(pkg) {
  return `package ${pkg}.calleroverlay

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class CallerOverlayPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(CallerOverlayModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
`;
}

function getCallerOverlayModuleKt(pkg) {
  return `package ${pkg}.calleroverlay

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class CallerOverlayModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val PREFS_NAME = "bharat_caller_overlay_prefs"
        const val KEY_ENABLED = "overlay_enabled"
        const val KEY_API_BASE = "api_base_url"
        const val KEY_AUTH_TOKEN = "auth_token"
        const val KEY_LAST_BG_CALL_ID = "last_bg_synced_call_id"
    }

    override fun getName(): String = "CallerOverlayModule"

    @ReactMethod
    fun isOverlaySupported(promise: Promise) {
        promise.resolve(Build.VERSION.SDK_INT >= Build.VERSION_CODES.M)
    }

    @ReactMethod
    fun canDrawOverlays(promise: Promise) {
        try {
            val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Settings.canDrawOverlays(reactContext)
            } else {
                true
            }
            promise.resolve(granted)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun requestOverlayPermission(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(reactContext)) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + reactContext.packageName)
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactContext.startActivity(intent)
                promise.resolve(false)
            } else {
                promise.resolve(true)
            }
        } catch (e: Exception) {
            promise.reject("OVERLAY_PERMISSION_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setOverlayConfig(enabled: Boolean, apiBaseUrl: String, authToken: String, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putBoolean(KEY_ENABLED, enabled)
                .putString(KEY_API_BASE, apiBaseUrl.trim().trimEnd('/'))
                .putString(KEY_AUTH_TOKEN, authToken.trim())
                .apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OVERLAY_CONFIG_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun clearOverlayConfig(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putBoolean(KEY_ENABLED, false)
                .remove(KEY_AUTH_TOKEN)
                .remove(KEY_API_BASE)
                .remove(KEY_LAST_BG_CALL_ID)
                .apply()
            CallerOverlayWindow.dismiss(reactContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OVERLAY_CLEAR_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun showPreviewOverlay(
        name: String,
        phone: String,
        entityType: String,
        subtitle: String,
        budget: String,
        entityId: String,
        promise: Promise
    ) {
        try {
            CallerOverlayWindow.show(
                context = reactContext,
                name = name,
                phone = phone,
                entityType = entityType,
                subtitle = subtitle,
                budget = budget,
                entityId = entityId,
                directionLabel = "PREVIEW OVERLAY"
            )
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OVERLAY_SHOW_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun dismissOverlay(promise: Promise) {
        try {
            CallerOverlayWindow.dismiss(reactContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OVERLAY_DISMISS_ERROR", e.message, e)
        }
    }
}
`;
}

function getCallerOverlayWindowKt(pkg) {
  return `package ${pkg}.calleroverlay

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView

object CallerOverlayWindow {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeView: View? = null

    private fun dp(context: Context, value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            context.resources.displayMetrics
        ).toInt()
    }

    fun show(
        context: Context,
        name: String,
        phone: String,
        entityType: String,
        subtitle: String,
        budget: String,
        entityId: String,
        directionLabel: String
    ) {
        val appContext = context.applicationContext
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(appContext)) {
            return
        }

        mainHandler.post {
            try {
                dismissInternal(appContext)
                val windowManager = appContext.getSystemService(Context.WINDOW_SERVICE) as WindowManager
                val card = buildCard(appContext, name, phone, entityType, subtitle, budget, entityId, directionLabel)

                val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                } else {
                    @Suppress("DEPRECATION")
                    WindowManager.LayoutParams.TYPE_PHONE
                }

                val params = WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    layoutType,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED,
                    PixelFormat.TRANSLUCENT
                ).apply {
                    gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
                    y = dp(appContext, 72)
                }

                var initialY = 0
                var initialTouchY = 0f
                card.setOnTouchListener { _, event ->
                    when (event.action) {
                        MotionEvent.ACTION_DOWN -> {
                            initialY = params.y
                            initialTouchY = event.rawY
                            false
                        }
                        MotionEvent.ACTION_MOVE -> {
                            params.y = initialY + (event.rawY - initialTouchY).toInt()
                            try {
                                windowManager.updateViewLayout(card, params)
                            } catch (_: Exception) {}
                            true
                        }
                        else -> false
                    }
                }

                windowManager.addView(card, params)
                activeView = card
            } catch (_: Exception) {
                // Fail safely if window token cannot be attached
            }
        }
    }

    fun dismiss(context: Context) {
        val appContext = context.applicationContext
        mainHandler.post { dismissInternal(appContext) }
    }

    private fun dismissInternal(appContext: Context) {
        val view = activeView ?: return
        try {
            val windowManager = appContext.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            windowManager.removeView(view)
        } catch (_: Exception) {
        } finally {
            activeView = null
        }
    }

    private fun buildDeepLink(entityType: String, entityId: String, phone: String): String {
        val cleanId = Uri.encode(entityId)
        val cleanPhone = Uri.encode(phone)
        return when (entityType.lowercase()) {
            "lead" -> "bharatproperties://lead-detail?id=" + cleanId
            "deal" -> "bharatproperties://deal-detail?id=" + cleanId
            "contact" -> "bharatproperties://contact-detail?id=" + cleanId
            "inventory" -> "bharatproperties://inventory-detail?id=" + cleanId
            else -> "bharatproperties://add-lead?mobile=" + cleanPhone
        }
    }

    private fun buildCard(
        appContext: Context,
        name: String,
        phone: String,
        entityType: String,
        subtitle: String,
        budget: String,
        entityId: String,
        directionLabel: String
    ): View {
        val wrapper = LinearLayout(appContext).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(appContext, 14), 0, dp(appContext, 14), 0)
        }

        val cardBg = GradientDrawable().apply {
            setColor(Color.parseColor("#0B1E3D"))
            cornerRadius = dp(appContext, 18).toFloat()
            setStroke(dp(appContext, 1), Color.parseColor("#3B82F6"))
        }

        val card = LinearLayout(appContext).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg
            elevation = dp(appContext, 10).toFloat()
            setPadding(dp(appContext, 16), dp(appContext, 14), dp(appContext, 16), dp(appContext, 14))
        }

        val topRow = LinearLayout(appContext).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        val badgeBg = GradientDrawable().apply {
            setColor(Color.parseColor("#1D4ED8"))
            cornerRadius = dp(appContext, 10).toFloat()
        }
        val badgeView = TextView(appContext).apply {
            text = if (entityType.equals("Anonymous", true)) "UNSAVED NUMBER" else directionLabel + " · " + entityType.uppercase()
            textSize = 10f
            setTextColor(Color.parseColor("#DBEAFE"))
            background = badgeBg
            setPadding(dp(appContext, 8), dp(appContext, 3), dp(appContext, 8), dp(appContext, 3))
        }

        val spacer = View(appContext).apply {
            layoutParams = LinearLayout.LayoutParams(0, 1, 1f)
        }

        val closeBtn = TextView(appContext).apply {
            text = "✕"
            textSize = 15f
            setTextColor(Color.parseColor("#CBD5E1"))
            setPadding(dp(appContext, 8), dp(appContext, 2), dp(appContext, 4), dp(appContext, 2))
            setOnClickListener { dismiss(appContext) }
        }

        topRow.addView(badgeView)
        topRow.addView(spacer)
        topRow.addView(closeBtn)

        val nameView = TextView(appContext).apply {
            text = name.ifBlank { "Bharat CRM Caller" }
            textSize = 17f
            setTextColor(Color.WHITE)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(appContext, 8), 0, dp(appContext, 2))
        }

        val phoneView = TextView(appContext).apply {
            text = phone
            textSize = 12f
            setTextColor(Color.parseColor("#93C5FD"))
        }

        card.addView(topRow)
        card.addView(nameView)
        card.addView(phoneView)

        val detailsLine = listOf(subtitle, budget).filter { it.isNotBlank() }.joinToString("  •  ")
        if (detailsLine.isNotBlank()) {
            val detailView = TextView(appContext).apply {
                text = detailsLine
                textSize = 12f
                setTextColor(Color.parseColor("#E2E8F0"))
                maxLines = 2
                ellipsize = TextUtils.TruncateAt.END
                setPadding(0, dp(appContext, 8), 0, 0)
            }
            card.addView(detailView)
        }

        val actionBtnBg = GradientDrawable().apply {
            setColor(Color.parseColor("#2563EB"))
            cornerRadius = dp(appContext, 10).toFloat()
        }
        val ctaLabel = if (entityId.isNotBlank() && !entityType.equals("Anonymous", true)) {
            "Open " + entityType + " in Bharat CRM →"
        } else {
            "+ Save Caller as Lead in CRM →"
        }
        val actionView = TextView(appContext).apply {
            text = ctaLabel
            textSize = 12f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            background = actionBtnBg
            setPadding(dp(appContext, 12), dp(appContext, 8), dp(appContext, 12), dp(appContext, 8))
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(appContext, 10) }
            layoutParams = lp
            setOnClickListener {
                try {
                    val uri = Uri.parse(buildDeepLink(entityType, entityId, phone))
                    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                        setPackage(appContext.packageName)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    }
                    appContext.startActivity(intent)
                } catch (_: Exception) {}
                dismiss(appContext)
            }
        }
        card.addView(actionView)

        wrapper.addView(card)
        return wrapper
    }
}
`;
}

function getIncomingCallReceiverKt(pkg) {
  return `package ${pkg}.calleroverlay

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.CallLog
import android.provider.Settings
import android.telephony.TelephonyManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class IncomingCallReceiver : BroadcastReceiver() {

    companion object {
        private val executor = Executors.newSingleThreadExecutor()
        @Volatile private var lastLookupPhone: String? = null
        @Volatile private var lastLookupTs: Long = 0L
        @Volatile private var lastIdleSyncTs: Long = 0L
    }

    private fun handleCallEndedBackgroundSync(context: Context) {
        val prefs = context.getSharedPreferences(CallerOverlayModule.PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(CallerOverlayModule.KEY_ENABLED, false)) return

        val apiBase = prefs.getString(CallerOverlayModule.KEY_API_BASE, "") ?: ""
        val authToken = prefs.getString(CallerOverlayModule.KEY_AUTH_TOKEN, "") ?: ""
        if (apiBase.isBlank() || authToken.isBlank()) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            context.checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }

        val now = System.currentTimeMillis()
        if (now - lastIdleSyncTs < 3000L) return
        lastIdleSyncTs = now

        val pendingResult = goAsync()
        executor.execute {
            var conn: HttpURLConnection? = null
            try {
                // Allow Android CallLog ContentProvider a brief beat to commit the finished call
                Thread.sleep(2200L)

                val minTs = System.currentTimeMillis() - 180_000L
                val projection = arrayOf(
                    CallLog.Calls.NUMBER,
                    CallLog.Calls.TYPE,
                    CallLog.Calls.DATE,
                    CallLog.Calls.DURATION,
                    CallLog.Calls.CACHED_NAME
                )
                val cursor = context.contentResolver.query(
                    CallLog.Calls.CONTENT_URI,
                    projection,
                    CallLog.Calls.DATE + " >= ?",
                    arrayOf(minTs.toString()),
                    CallLog.Calls.DATE + " DESC"
                )

                var payloadCall: JSONObject? = null
                var mobileId = ""
                cursor?.use { c ->
                    if (c.moveToFirst()) {
                        val number = (c.getString(0) ?: "").trim()
                        val typeCode = c.getInt(1)
                        val dateMs = c.getLong(2)
                        val durationSec = c.getLong(3)
                        val cachedName = c.getString(4) ?: ""
                        if (number.isNotBlank() && dateMs > 0L) {
                            mobileId = number + "_" + dateMs
                            val typeStr = when (typeCode) {
                                CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                                CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                                CallLog.Calls.MISSED_TYPE, CallLog.Calls.REJECTED_TYPE -> "MISSED"
                                else -> "UNKNOWN"
                            }
                            payloadCall = JSONObject().apply {
                                put("id", mobileId)
                                put("number", number)
                                put("type", typeStr)
                                put("duration", durationSec)
                                put("timestamp", dateMs)
                                if (cachedName.isNotBlank()) put("name", cachedName)
                            }
                        }
                    }
                }

                if (payloadCall == null || mobileId.isBlank()) return@execute
                val alreadySynced = prefs.getString(CallerOverlayModule.KEY_LAST_BG_CALL_ID, "") ?: ""
                if (alreadySynced == mobileId) return@execute

                val bodyJson = JSONObject().apply {
                    put("calls", JSONArray().apply { put(payloadCall) })
                    put("messages", JSONArray())
                }

                val url = URL(apiBase + "/activities/mobile-sync")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 4500
                    readTimeout = 4500
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Authorization", "Bearer " + authToken)
                }
                OutputStreamWriter(conn!!.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(bodyJson.toString())
                    writer.flush()
                }
                if (conn!!.responseCode in 200..299) {
                    prefs.edit().putString(CallerOverlayModule.KEY_LAST_BG_CALL_ID, mobileId).apply()
                }
            } catch (_: Exception) {
                // Silent fail so native Telephony broadcast never crashes
            } finally {
                conn?.disconnect()
                pendingResult.finish()
            }
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return

        val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        if (state == TelephonyManager.EXTRA_STATE_IDLE) {
            CallerOverlayWindow.dismiss(context)
            handleCallEndedBackgroundSync(context)
            return
        }

        if (state != TelephonyManager.EXTRA_STATE_RINGING && state != TelephonyManager.EXTRA_STATE_OFFHOOK) {
            return
        }

        val prefs = context.getSharedPreferences(CallerOverlayModule.PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(CallerOverlayModule.KEY_ENABLED, false)) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(context)) {
            return
        }

        @Suppress("DEPRECATION")
        val rawNumber = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER) ?: return
        val digits = rawNumber.replace(Regex("[^0-9]"), "")
        val tail10 = if (digits.length > 10) digits.substring(digits.length - 10) else digits
        if (tail10.length < 4) return

        val now = System.currentTimeMillis()
        if (tail10 == lastLookupPhone && now - lastLookupTs < 5000L) return
        lastLookupPhone = tail10
        lastLookupTs = now

        val apiBase = prefs.getString(CallerOverlayModule.KEY_API_BASE, "") ?: ""
        val authToken = prefs.getString(CallerOverlayModule.KEY_AUTH_TOKEN, "") ?: ""
        if (apiBase.isBlank() || authToken.isBlank()) return

        val directionLabel = if (state == TelephonyManager.EXTRA_STATE_RINGING) "INCOMING CALL" else "ACTIVE CALL"
        val pendingResult = goAsync()

        executor.execute {
            var conn: HttpURLConnection? = null
            try {
                val url = URL(apiBase + "/calls/caller-id?phone=" + Uri.encode(tail10))
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 3500
                    readTimeout = 3500
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Authorization", "Bearer " + authToken)
                }

                if (conn.responseCode in 200..299) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    val data = root.optJSONObject("data")
                    if (data != null) {
                        val name = data.optString("name", "Unknown Caller")
                        val entityType = data.optString("type", "Anonymous")
                        val entityId = data.optString("entityId", "")
                        val budget = data.optString("budget", "")
                        val subtitle = listOf(
                            data.optString("projectName", ""),
                            data.optString("intent", ""),
                            data.optString("status", "")
                        ).filter { it.isNotBlank() && it != "null" }.joinToString(" · ")

                        CallerOverlayWindow.show(
                            context = context,
                            name = name,
                            phone = rawNumber,
                            entityType = entityType,
                            subtitle = subtitle,
                            budget = if (budget == "null") "" else budget,
                            entityId = if (entityId == "null") "" else entityId,
                            directionLabel = directionLabel
                        )
                    }
                }
            } catch (_: Exception) {
                // Silent fail so native Telephony broadcast never stalls
            } finally {
                conn?.disconnect()
                pendingResult.finish()
            }
        }
    }
}
`;
}

function addMainApplicationRegistration(contents, pkg) {
  const importLine = `import ${pkg}.calleroverlay.CallerOverlayPackage`;
  let updated = contents;

  if (!updated.includes(importLine)) {
    if (updated.includes('package ')) {
      updated = updated.replace(/(package\s+[^\r\n]+[\r\n]+)/, `$1${importLine}\n`);
    }
  }

  if (!updated.includes('CallerOverlayPackage()')) {
    if (updated.includes('PackageList(this).packages.apply {')) {
      updated = updated.replace(
        /(PackageList\(this\)\.packages\.apply\s*\{)/,
        '$1\n            add(CallerOverlayPackage())'
      );
    } else if (updated.includes('val packages = PackageList(this).packages')) {
      updated = updated.replace(
        /(val packages = PackageList\(this\)\.packages[^\r\n]*)/,
        '$1\n          packages.add(CallerOverlayPackage())'
      );
    }
  }

  return updated;
}

const withCallerOverlay = (config) => {
  config = withAndroidManifest(config, async (config) => {
    const manifest = config.modResults.manifest;

    if (!manifest['uses-permission']) {
      manifest['uses-permission'] = [];
    }
    const permissions = [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_PHONE_STATE',
      'android.permission.READ_CALL_LOG',
    ];
    for (const perm of permissions) {
      const exists = manifest['uses-permission'].some((p) => p.$?.['android:name'] === perm);
      if (!exists) {
        manifest['uses-permission'].push({ $: { 'android:name': perm } });
      }
    }

    if (!manifest.application) {
      manifest.application = [{}];
    }
    const app = manifest.application[0];
    if (!app.receiver) {
      app.receiver = [];
    }

    const exists = app.receiver.some((r) => r.$?.['android:name'] === RECEIVER_NAME);
    if (!exists) {
      app.receiver.push({
        $: {
          'android:name': RECEIVER_NAME,
          'android:enabled': 'true',
          'android:exported': 'true',
        },
        'intent-filter': [
          {
            action: [
              {
                $: { 'android:name': 'android.intent.action.PHONE_STATE' },
              },
            ],
          },
        ],
      });
    }

    return config;
  });

  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const pkg = config.android?.package || 'com.bharatproperties.crm';
      const pkgPath = pkg.replace(/\./g, '/');
      const targetDir = path.join(
        config.modRequest.platformProjectRoot,
        'app/src/main/java',
        pkgPath,
        'calleroverlay'
      );
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, 'CallerOverlayPackage.kt'), getCallerOverlayPackageKt(pkg), 'utf8');
      fs.writeFileSync(path.join(targetDir, 'CallerOverlayModule.kt'), getCallerOverlayModuleKt(pkg), 'utf8');
      fs.writeFileSync(path.join(targetDir, 'CallerOverlayWindow.kt'), getCallerOverlayWindowKt(pkg), 'utf8');
      fs.writeFileSync(path.join(targetDir, 'IncomingCallReceiver.kt'), getIncomingCallReceiverKt(pkg), 'utf8');
      return config;
    },
  ]);

  config = withMainApplication(config, (config) => {
    const pkg = config.android?.package || 'com.bharatproperties.crm';
    if (config.modResults?.language === 'kt' || String(config.modResults?.path || '').endsWith('.kt')) {
      config.modResults.contents = addMainApplicationRegistration(config.modResults.contents, pkg);
    }
    return config;
  });

  return config;
};

module.exports = withCallerOverlay;
module.exports.addMainApplicationRegistration = addMainApplicationRegistration;
